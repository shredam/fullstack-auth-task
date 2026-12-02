import { ConflictException } from '@nestjs/common';
import { Model, mongo, Types } from 'mongoose';
import { User, UserDocument } from './schemas/user.schema';
import { UsersService } from './users.service';

describe('UsersService', () => {
  const userModel = { create: jest.fn(), findById: jest.fn(), findOne: jest.fn() };
  const service = new UsersService(userModel as unknown as Model<User>);
  const data = { email: 'jane@example.com', name: 'Jane', passwordHash: 'hash' };

  beforeEach(() => jest.clearAllMocks());

  it('maps a duplicate-key error to 409 Conflict', async () => {
    userModel.create.mockRejectedValue(
      new mongo.MongoServerError({ message: 'E11000 duplicate key', code: 11000 }),
    );
    await expect(service.create(data)).rejects.toThrow(
      new ConflictException('An account with this email already exists'),
    );
  });

  it('rethrows other database errors unchanged', async () => {
    const error = new Error('connection lost');
    userModel.create.mockRejectedValue(error);
    await expect(service.create(data)).rejects.toBe(error);
  });

  it('explicitly selects the password hash only for credential checks', async () => {
    const exec = jest.fn().mockResolvedValue(null);
    const select = jest.fn().mockReturnValue({ exec });
    userModel.findOne.mockReturnValue({ select });

    await service.findByEmailWithPassword('jane@example.com');

    expect(userModel.findOne).toHaveBeenCalledWith({ email: 'jane@example.com' });
    expect(select).toHaveBeenCalledWith('+passwordHash');
  });

  it('maps a user to its public shape without the password hash', () => {
    const id = new Types.ObjectId();
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    const user = {
      id: id.toString(),
      email: 'jane@example.com',
      name: 'Jane',
      passwordHash: 'secret-hash',
      createdAt,
    } as unknown as UserDocument;

    expect(service.toPublic(user)).toEqual({
      id: id.toString(),
      email: 'jane@example.com',
      name: 'Jane',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
  });
});
