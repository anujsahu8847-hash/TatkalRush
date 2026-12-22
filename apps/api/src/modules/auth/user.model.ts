import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

// One document per (simulated) user. Login is by phone + mock OTP.
const userSchema = new Schema(
  {
    // unique: true creates a unique index -> two accounts can't share a phone.
    phone: { type: String, required: true, unique: true, trim: true, match: /^[6-9]\d{9}$/ },
    isVerified: { type: Boolean, default: false },
    // 0 = looks human, higher = looks like a bot. Used by bot defences in Week 4.
    riskScore: { type: Number, default: 0, min: 0, max: 100 },
  },
  // timestamps adds createdAt + updatedAt automatically. createdAt is used later for the "account age" rule.
  { timestamps: true },
);

export type User = InferSchemaType<typeof userSchema>;
export type UserDoc = HydratedDocument<User>;
export const UserModel = model('User', userSchema, 'users');
