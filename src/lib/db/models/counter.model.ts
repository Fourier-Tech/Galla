import mongoose, { ClientSession, Document, Model, Schema, Types } from "mongoose";

export type SequenceType =
  | "product_sale"
  | "service_booking"
  | "package_sale"
  | "mixed"
  | "purchase_order"
  | "expense"
  | "academy_enrollment";

export const SEQUENCE_TYPE_CODES: Record<SequenceType, string> = {
  product_sale: "P",
  service_booking: "S",
  package_sale: "K",
  mixed: "M",
  purchase_order: "PO",
  expense: "EXP",
  academy_enrollment: "AC",
};

export interface NextSequenceOptions {
  tenantId: Types.ObjectId | string;
  tenantCode?: string;
  type: SequenceType | string;
  date?: Date;
  session?: ClientSession;
}

export interface SequenceResult {
  fullNumber: string;
  shortNumber: string;
  seq: number;
}

export interface ICounter extends Document {
  tenantId?: Types.ObjectId | null;
  name: string;
  seq: number;
}

export interface ICounterModel extends Model<ICounter> {
  getNextTenantCode(session?: ClientSession): Promise<string>;
  getNextSequence(options: NextSequenceOptions): Promise<SequenceResult>;
}

const CounterSchema = new Schema<ICounter>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: false,
      default: null,
      index: true,
      immutable: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    seq: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

CounterSchema.index({ tenantId: 1, name: 1 }, { unique: true });

CounterSchema.statics.getNextTenantCode = async function (
  session?: ClientSession
): Promise<string> {
  let existingMax = 0;
  try {
    const existingDocs = await this.db
      .collection("tenants")
      .find(
        { tenantCode: { $regex: /^\d+$/ } },
        { projection: { tenantCode: 1 }, session }
      )
      .toArray();
    for (const doc of existingDocs as Array<{ tenantCode?: string }>) {
      const n = parseInt(doc.tenantCode || "0", 10);
      if (!Number.isNaN(n) && n > existingMax) existingMax = n;
    }
  } catch {
    // Non-fatal if collection check unavailable before first tenant exists
  }

  let counter = await this.findOneAndUpdate(
    { tenantId: null, name: "tenant_code" },
    { $inc: { seq: 1 } },
    { upsert: true, new: true, setDefaultsOnInsert: true, session }
  );

  if (counter.seq <= existingMax) {
    counter =
      (await this.findOneAndUpdate(
        { tenantId: null, name: "tenant_code", seq: { $lt: existingMax + 1 } },
        { $set: { seq: existingMax + 1 } },
        { new: true, session }
      )) || counter;
  }

  return String(counter.seq).padStart(4, "0");
};

CounterSchema.statics.getNextSequence = async function (
  options: NextSequenceOptions
): Promise<SequenceResult> {
  const { tenantId, type, date, session } = options;
  let tenantCode = options.tenantCode;

  // Resolve tenantCode if not provided
  if (!tenantCode) {
    const tenant = await mongoose
      .model("Tenant")
      .findById(tenantId)
      .select("tenantCode")
      .session(session || null)
      .lean();
    tenantCode = (tenant as { tenantCode?: string } | null)?.tenantCode || "0001";
  }

  // Map type to short code
  const typeCode =
    SEQUENCE_TYPE_CODES[type as SequenceType] || (type as string).toUpperCase();

  // Calculate YYMM based on provided date or current date
  const targetDate = date ? new Date(date) : new Date();
  const yy = String(targetDate.getFullYear()).slice(-2);
  const mm = String(targetDate.getMonth() + 1).padStart(2, "0");
  const yymm = `${yy}${mm}`;

  const counterKey = `${typeCode}_${yymm}`;

  const counter = await this.findOneAndUpdate(
    { tenantId: new Types.ObjectId(tenantId.toString()), name: counterKey },
    { $inc: { seq: 1 } },
    { upsert: true, new: true, setDefaultsOnInsert: true, session }
  );

  const paddedSeq = String(counter.seq).padStart(4, "0");
  const shortNumber = `${typeCode}-${yymm}-${paddedSeq}`;
  const fullNumber = `${tenantCode}-${shortNumber}`;

  return { fullNumber, shortNumber, seq: counter.seq };
};

export const Counter = (mongoose.models.Counter ||
  mongoose.model<ICounter, ICounterModel>(
    "Counter",
    CounterSchema
  )) as ICounterModel;

export default Counter;
