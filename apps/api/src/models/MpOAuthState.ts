import mongoose, { Schema } from "mongoose";

const mpOAuthStateSchema = new Schema({
  state: { type: String, required: true, unique: true },
  venueId: { type: Schema.Types.ObjectId, ref: "Venue", required: true },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  codeVerifier: { type: String, required: true },
  client: { type: String, required: true },
  returnUrl: { type: String },
  expiresAt: { type: Date, required: true },
});

mpOAuthStateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const MpOAuthState = mongoose.model("MpOAuthState", mpOAuthStateSchema);
