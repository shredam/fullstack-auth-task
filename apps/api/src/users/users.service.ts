import type { PublicUser } from '@app/shared';
import { ConflictException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, mongo } from 'mongoose';
import { User, UserDocument } from './schemas/user.schema';

interface CreateUserData {
  email: string;
  name: string;
  passwordHash: string;
}

const DUPLICATE_KEY_ERROR = 11000;

@Injectable()
export class UsersService {
  constructor(@InjectModel(User.name) private readonly userModel: Model<User>) {}

  async create(data: CreateUserData): Promise<UserDocument> {
    try {
      return await this.userModel.create(data);
    } catch (error) {
      // The unique index is the source of truth: it also covers concurrent sign-ups.
      if (error instanceof mongo.MongoServerError && error.code === DUPLICATE_KEY_ERROR) {
        throw new ConflictException('An account with this email already exists');
      }
      throw error;
    }
  }

  findById(id: string): Promise<UserDocument | null> {
    return this.userModel.findById(id).exec();
  }

  /** Includes the password hash; use only for credential checks. */
  findByEmailWithPassword(email: string): Promise<UserDocument | null> {
    return this.userModel.findOne({ email }).select('+passwordHash').exec();
  }

  /** Explicit mapping so internal fields can never leak into responses by accident. */
  toPublic(user: UserDocument): PublicUser {
    return {
      id: user.id as string,
      email: user.email,
      name: user.name,
      createdAt: user.createdAt.toISOString(),
    };
  }
}
