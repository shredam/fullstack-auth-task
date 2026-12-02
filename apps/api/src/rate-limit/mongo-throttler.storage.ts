import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { ThrottlerStorage } from '@nestjs/throttler';
import { Model, mongo } from 'mongoose';
import { RateLimit } from './rate-limit.schema';

/** Same shape as @nestjs/throttler's ThrottlerStorageRecord (times are in seconds). */
export interface RateLimitRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

const DUPLICATE_KEY_ERROR = 11000;
const EPOCH = new Date(0);

/**
 * Throttler storage shared by every API instance, kept in MongoDB (already a dependency, so no
 * extra service such as Redis to run). Each hit is one atomic update: concurrent requests on
 * different instances can never both slip under the limit.
 *
 * Semantics match the in-memory storage of @nestjs/throttler: a key that goes over `limit` hits in
 * its window is blocked for `blockDuration`, and starts a fresh window once the block ends.
 */
@Injectable()
export class MongoThrottlerStorage implements ThrottlerStorage {
  constructor(@InjectModel(RateLimit.name) private readonly model: Model<RateLimit>) {}

  /** `ttl` and `blockDuration` are in milliseconds, as @nestjs/throttler passes them. */
  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
  ): Promise<RateLimitRecord> {
    const doc = await this.withUpsertRetry(() =>
      this.model.collection.findOneAndUpdate(
        { _id: key as never },
        this.incrementPipeline(ttl, limit, blockDuration),
        { upsert: true, returnDocument: 'after' },
      ),
    );
    if (!doc) throw new Error(`Rate limit update for ${key} returned no document`);
    return this.toRecord(doc.hits as number, doc.expiresAt as Date, doc.blockedUntil as Date);
  }

  /** Seconds left on the key's block, or 0 when it is not blocked. Does not count a hit. */
  async blockedFor(key: string): Promise<number> {
    const doc = await this.model.collection.findOne({
      _id: key as never,
      $expr: { $gt: ['$blockedUntil', '$$NOW'] },
    });
    return doc ? secondsUntil(doc.blockedUntil as Date) : 0;
  }

  async reset(key: string): Promise<void> {
    await this.model.collection.deleteOne({ _id: key as never });
  }

  /**
   * Runs entirely on the server ($$NOW is MongoDB's clock), so instances with skewed clocks agree.
   */
  private incrementPipeline(ttl: number, limit: number, blockDuration: number) {
    const blocked = { $gt: [{ $ifNull: ['$blockedUntil', EPOCH] }, '$$NOW'] };
    const blockEnded = {
      $and: [{ $ne: [{ $type: '$blockedUntil' }, 'missing'] }, { $not: [blocked] }],
    };
    const windowEnded = { $lte: [{ $ifNull: ['$expiresAt', EPOCH] }, '$$NOW'] };

    return [
      { $set: { _blocked: blocked, _fresh: { $or: [windowEnded, blockEnded] } } },
      {
        $set: {
          hits: {
            $switch: {
              branches: [
                { case: '$_blocked', then: '$hits' },
                { case: '$_fresh', then: 1 },
              ],
              default: { $add: ['$hits', 1] },
            },
          },
          expiresAt: {
            $cond: [
              { $and: [{ $not: ['$_blocked'] }, '$_fresh'] },
              { $add: ['$$NOW', ttl] },
              '$expiresAt',
            ],
          },
        },
      },
      {
        $set: {
          blockedUntil: {
            $switch: {
              branches: [
                { case: '$_blocked', then: '$blockedUntil' },
                { case: { $gt: ['$hits', limit] }, then: { $add: ['$$NOW', blockDuration] } },
                { case: '$_fresh', then: '$$REMOVE' },
              ],
              default: '$blockedUntil',
            },
          },
        },
      },
      { $set: { purgeAt: { $max: ['$expiresAt', '$blockedUntil'] } } },
      { $unset: ['_blocked', '_fresh'] },
    ];
  }

  private toRecord(hits: number, expiresAt: Date, blockedUntil?: Date): RateLimitRecord {
    const timeToBlockExpire = blockedUntil ? secondsUntil(blockedUntil) : 0;
    return {
      totalHits: hits,
      timeToExpire: secondsUntil(expiresAt),
      isBlocked: timeToBlockExpire > 0,
      timeToBlockExpire,
    };
  }

  /** Two first hits on a new key can race to insert it: the loser retries as an update. */
  private async withUpsertRetry<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof mongo.MongoServerError && error.code === DUPLICATE_KEY_ERROR) {
        return operation();
      }
      throw error;
    }
  }
}

function secondsUntil(date: Date): number {
  return Math.max(0, Math.ceil((date.getTime() - Date.now()) / 1000));
}
