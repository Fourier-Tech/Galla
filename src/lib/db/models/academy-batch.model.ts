import mongoose, { Document, Model, Schema, Types } from "mongoose";

export type AcademyBatchStatus = "upcoming" | "ongoing" | "completed" | "cancelled";

export interface IAcademyBatchDateOverride {
  dateYmd: string;
  type: "rescheduled" | "holiday";
  startTime?: string;
  endTime?: string;
  startMinutes?: number;
  endMinutes?: number;
  reason?: string;
  updatedAt?: Date;
}

export interface IAcademyBatchAttendanceRecord {
  dateYmd: string;
  presentEnrollmentIds: Types.ObjectId[];
  updatedAt?: Date;
}

export interface IAcademyBatchDaySchedule {
  day: string;
  startTime: string;
  endTime: string;
  startMinutes: number;
  endMinutes: number;
}

export interface IAcademyBatch extends Document {
  tenantId: Types.ObjectId;
  courseId: Types.ObjectId;
  courseName: string;
  tutorId: Types.ObjectId;
  tutorName: string;
  name: string;
  startDate: Date;
  endDate: Date;
  daysOfWeek: string[];
  startTime: string;
  endTime: string;
  startMinutes: number;
  endMinutes: number;
  daySchedules?: IAcademyBatchDaySchedule[];
  maxSeats?: number | null;
  batchFee: number;
  status: AcademyBatchStatus;
  dateOverrides?: IAcademyBatchDateOverride[];
  attendanceRecords?: IAcademyBatchAttendanceRecord[];
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const AcademyBatchSchema = new Schema<IAcademyBatch>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
      index: true,
      immutable: true,
    },
    courseId: {
      type: Schema.Types.ObjectId,
      ref: "AcademyCourse",
      required: true,
      index: true,
    },
    courseName: {
      type: String,
      required: true,
      trim: true,
    },
    tutorId: {
      type: Schema.Types.ObjectId,
      ref: "AcademyTutor",
      required: true,
      index: true,
    },
    tutorName: {
      type: String,
      required: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    startDate: {
      type: Date,
      required: true,
      index: true,
    },
    endDate: {
      type: Date,
      required: true,
      index: true,
    },
    daysOfWeek: {
      type: [String],
      required: true,
      validate: {
        validator: (arr: string[]) => Array.isArray(arr) && arr.length > 0,
        message: "Select at least one class weekday",
      },
    },
    startTime: {
      type: String,
      required: true,
      trim: true,
    },
    endTime: {
      type: String,
      required: true,
      trim: true,
    },
    startMinutes: {
      type: Number,
      required: true,
      min: 0,
      max: 1439,
    },
    endMinutes: {
      type: Number,
      required: true,
      min: 1,
      max: 1440,
    },
    daySchedules: {
      type: [
        {
          day: { type: String, required: true, trim: true },
          startTime: { type: String, required: true, trim: true },
          endTime: { type: String, required: true, trim: true },
          startMinutes: { type: Number, required: true, min: 0, max: 1439 },
          endMinutes: { type: Number, required: true, min: 1, max: 1440 },
        },
      ],
      default: [],
    },
    maxSeats: {
      type: Number,
      min: 1,
      default: null,
    },
    batchFee: {
      type: Number,
      required: true,
      min: 0,
    },
    status: {
      type: String,
      enum: ["upcoming", "ongoing", "completed", "cancelled"],
      default: "upcoming",
      index: true,
    },
    dateOverrides: {
      type: [
        {
          dateYmd: { type: String, required: true, trim: true },
          type: { type: String, enum: ["rescheduled", "holiday"], required: true },
          startTime: { type: String, trim: true },
          endTime: { type: String, trim: true },
          startMinutes: { type: Number },
          endMinutes: { type: Number },
          reason: { type: String, trim: true },
          updatedAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    attendanceRecords: {
      type: [
        {
          dateYmd: { type: String, required: true, trim: true },
          presentEnrollmentIds: [{ type: Schema.Types.ObjectId, ref: "AcademyEnrollment" }],
          updatedAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    notes: {
      type: String,
      trim: true,
    },
  },
  { timestamps: true },
);

AcademyBatchSchema.index({ tenantId: 1, status: 1, startDate: 1 });
AcademyBatchSchema.index({ tenantId: 1, tutorId: 1, status: 1 });

// Ensure hot-reloaded dev server picks up newly added subdocument paths
if (
  mongoose.models.AcademyBatch &&
  (!mongoose.models.AcademyBatch.schema.path("dateOverrides") ||
    !mongoose.models.AcademyBatch.schema.path("daySchedules") ||
    !mongoose.models.AcademyBatch.schema.path("attendanceRecords"))
) {
  delete mongoose.models.AcademyBatch;
}

export const AcademyBatch: Model<IAcademyBatch> =
  mongoose.models.AcademyBatch ||
  mongoose.model<IAcademyBatch>("AcademyBatch", AcademyBatchSchema);
