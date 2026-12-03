import mongoose, { Document, Model, Schema } from "mongoose";

export interface IRateLimitEntry extends Document {
  key: string;
  count: number;
  resetAt: Date;
}

const RateLimitEntrySchema = new Schema<IRateLimitEntry>(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    count: {
      type: Number,
      required: true,
      default: 0,
    },
    resetAt: {
      type: Date,
      required: true,
      index: { expireAfterSeconds: 0 },
    },
  },
  {
    timestamps: false,
  }
);

export const RateLimitEntry: Model<IRateLimitEntry> =
  mongoose.models.RateLimitEntry ||
  mongoose.model<IRateLimitEntry>("RateLimitEntry", RateLimitEntrySchema);

export default RateLimitEntry;
