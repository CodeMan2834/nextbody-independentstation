"use server";

import { z } from "zod";
import { createHash, randomUUID } from "node:crypto";
import { BUSINESS_TYPES, INQUIRY_TYPES, COUNTRIES, PRODUCTS } from "@/lib/inquiry-options";
import { database } from "@/lib/outreach/store.mjs";
import { beginInquiry, markNotification } from "@/lib/website-inquiries";
import { recordSuccessfulInquiry } from "@/lib/analytics/inquiry";
import { sendInquiryEmail } from "@/lib/email";

const inquirySchema = z.object({
  fullName: z.string().trim().min(2, "Name is required").max(120, "Name is too long").regex(/^[^\r\n\x00]*$/, "Enter a valid name"),
  email: z.string().trim().email("Valid email required").max(254),
  phone: z
    .string().trim().max(40, "Phone number is too long")
    .min(8, "Phone / WhatsApp is required")
    .regex(/^[+\d][\d\s()-]{6,}$/, "Enter a valid phone number with country code"),
  company: z.string().trim().min(2, "Company name is required").max(200, "Company name is too long").regex(/^[^\r\n\x00]*$/, "Enter a valid company name"),
  country: z.enum(COUNTRIES, { error: "Select a country or region from the list" }),
  inquiryType: z.enum(INQUIRY_TYPES, { error: "Select an inquiry type" }),
  businessType: z.enum(BUSINESS_TYPES, { error: "Select a business type" }),
  source: z.enum(["contact", "distributors"], { error: "Invalid inquiry form" }),
  productInterest: z.enum(PRODUCTS, { error: "Select a listed product" }).optional(),
  message: z.string().trim().max(5000, "Message must be under 5000 characters").optional(),
}).refine(data => data.source !== "distributors" || data.inquiryType === "Distributor Partnership", {
  message: "Select Distributor Partnership for this application", path: ["inquiryType"],
});

export type InquiryFormData = z.infer<typeof inquirySchema>;
export type InquiryResult =
  | { success: true }
  | { success: false; error: string };

export async function submitInquiry(
  formData: InquiryFormData,
  analyticsEventId?: string,
  submissionId?: string
): Promise<InquiryResult> {
  try {
    const parsed = inquirySchema.safeParse(formData);

    if (!parsed.success) {
      const errors = parsed.error.flatten().fieldErrors;
      const firstError = Object.values(errors).flat()[0] || "Validation failed";
      return { success: false, error: firstError };
    }

    const data = parsed.data;
    const nonce = z.uuid().safeParse(submissionId);
    // Bind retries to this exact submission. Do not share identifiers with analytics.
    const id = createHash("sha256").update(nonce.success ? nonce.data : randomUUID()).update(JSON.stringify(data)).digest("hex");
    let db;
    try {
      try {
        db = database();
        if (await beginInquiry(db, id, data)) return { success: true };
      } catch {
        db?.close();
        db = undefined;
        // Keep the original email channel available even if the operations database is down.
        console.error("[Inquiry] Summary unavailable, continuing by email");
      }
      let accepted = false;
      try {
        await sendInquiryEmail(data, id);
        accepted = true;
      } finally {
        if (db) {
          try { await markNotification(db, id, accepted ? "accepted" : "failed"); }
          catch { console.error("[Inquiry] Notification status unavailable"); }
        }
      }
    } finally {
      db?.close();
    }
    try { await recordSuccessfulInquiry(analyticsEventId, data.source === "distributors" ? "/distributors" : "/contact"); } catch { /* Optional statistics must not change the accepted inquiry result. */ }

    return { success: true };
  } catch {
    console.error("[Inquiry] Email submission failed");
    return {
      success: false,
      error: "Something went wrong. Please try again or email us directly.",
    };
  }
}
