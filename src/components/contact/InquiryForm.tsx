"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Combobox } from "@base-ui/react/combobox";
import { Check, ChevronDown, Loader2 } from "lucide-react";
import { submitInquiry } from "@/actions/submit-inquiry";
import type { InquiryFormData } from "@/actions/submit-inquiry";
import { BUSINESS_TYPES, COUNTRIES, INQUIRY_TYPES, PRODUCTS, matchesCountry } from "@/lib/inquiry-options";

const fieldClass =
  "min-w-0 w-full rounded-lg border border-white/15 bg-[var(--card)] px-3 py-3 text-base sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--brand)] focus:outline-none focus:ring-1 focus:ring-[var(--brand)]";

const labelClass = "mb-2 block text-sm font-medium text-[var(--text-primary)]";

function CountryPicker() {
  return (
    <Combobox.Root name="country" items={COUNTRIES} filter={matchesCountry} required autoHighlight autoComplete="country-name">
      <Combobox.InputGroup className="relative">
        <Combobox.Input
          id="country"
          className={`${fieldClass} pr-11`}
          placeholder="Search country or region"
          onFocus={event => event.currentTarget.select()}
        />
        <Combobox.Trigger aria-label="Show countries and regions" className="absolute inset-y-0 right-0 grid w-11 place-items-center text-[var(--text-muted)]">
          <ChevronDown size={17} aria-hidden />
        </Combobox.Trigger>
      </Combobox.InputGroup>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={6} className="z-[100] w-[var(--anchor-width)]">
          <Combobox.Popup className="rounded-lg border border-white/15 bg-[var(--card)] text-sm text-[var(--text-primary)] shadow-2xl">
            <Combobox.Empty className="p-3 text-[var(--text-muted)] empty:hidden">No match. Try another name or select Other.</Combobox.Empty>
            <Combobox.List className="max-h-[min(16rem,var(--available-height))] scroll-py-1 overflow-y-auto overscroll-contain p-1 empty:hidden">
              {(country: string) => (
                <Combobox.Item
                  key={country}
                  value={country}
                  className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-md px-3 py-2 data-highlighted:bg-[var(--brand)] data-highlighted:text-white"
                >
                  {country}
                  <Combobox.ItemIndicator><Check size={16} aria-hidden /></Combobox.ItemIndicator>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}

export function InquiryForm({ distributor = false, submitLabel }: { distributor?: boolean; submitLabel?: string }) {
  const router = useRouter();
  const submission = useRef<{ payload: string; id: string; analyticsId?: string } | null>(null);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);

    const formData = new FormData(e.currentTarget);
    const data: InquiryFormData = {
      fullName: (formData.get("fullName") as string)?.trim(),
      email: (formData.get("email") as string)?.trim(),
      phone: (formData.get("phone") as string)?.trim(),
      company: (formData.get("company") as string)?.trim(),
      country: formData.get("country") as InquiryFormData["country"],
      businessType: formData.get("businessType") as InquiryFormData["businessType"],
      inquiryType: formData.get("inquiryType") as InquiryFormData["inquiryType"],
      source: distributor ? "distributors" : "contact",
      productInterest: (formData.get("productInterest") || undefined) as InquiryFormData["productInterest"],
      message: (formData.get("message") as string)?.trim() || undefined,
    };

    // Retries of an unchanged inquiry use the same key even if analytics is disabled.
    const payload = JSON.stringify(data);
    if (submission.current?.payload !== payload) {
      submission.current = { payload, id: crypto.randomUUID() };
    }
    const attempt = submission.current;
    startTransition(async () => {
      let analyticsId: string | undefined;
      try {
        if (localStorage.getItem("nexbody-analytics-optout") !== "true" && localStorage.getItem("nexbody-analytics-consent") !== "denied" && document.documentElement.dataset.analyticsDisabled !== "true" && navigator.doNotTrack !== "1" && !(navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) {
          attempt.analyticsId ||= crypto.randomUUID();
          analyticsId = attempt.analyticsId;
        }
      } catch { /* Statistics is optional; the form must work with browser storage blocked. */ }
      const result = await submitInquiry(data, analyticsId, attempt.id).catch(() => ({
        success: false as const, error: "Connection interrupted. Please try again.",
      }));
      if (result.success) {
        window.dispatchEvent(new Event("nexbody:inquiry-success"));
        router.push("/success");
      } else {
        setError(result.error);
      }
    });
  };

  return (
    <form onSubmit={handleSubmit} className="@container space-y-5">
      <div className="grid gap-5 @lg:grid-cols-2 [&>div]:min-w-0">
        <div>
          <label htmlFor="inquiryType" className={labelClass}>Inquiry Type *</label>
          {distributor ? (
            <input id="inquiryType" name="inquiryType" className={fieldClass} readOnly value="Distributor Partnership" />
          ) : (
            <select id="inquiryType" name="inquiryType" className={fieldClass} required defaultValue="">
              <option value="" disabled>Select inquiry type</option>
              {INQUIRY_TYPES.map(type => <option key={type}>{type}</option>)}
            </select>
          )}
        </div>
        <div>
          <label htmlFor="businessType" className={labelClass}>Business Type *</label>
          <select id="businessType" name="businessType" className={fieldClass} required defaultValue="">
            <option value="" disabled>Select business type</option>
            {BUSINESS_TYPES.map(type => <option key={type}>{type}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="fullName" className={labelClass}>
            Full Name *
          </label>
          <input
            id="fullName"
            name="fullName"
            type="text"
            required
            autoComplete="name"
            className={fieldClass}
            placeholder="Ahmed Al Rashid"
          />
        </div>

        <div>
          <label htmlFor="email" className={labelClass}>
            Work Email *
          </label>
          <input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="email"
            className={fieldClass}
            placeholder="ahmed@gym.com"
          />
        </div>

        <div>
          <label htmlFor="phone" className={labelClass}>
            Phone *
          </label>
          <input
            id="phone"
            name="phone"
            type="tel"
            required
            autoComplete="tel"
            inputMode="tel"
            className={fieldClass}
            placeholder="+971 50 123 4567"
          />
          <span className="mt-1.5 block text-xs text-[var(--text-muted)]">
            Include country code (e.g. +971, +966, +66)
          </span>
        </div>

        <div>
          <label htmlFor="company" className={labelClass}>
            Company / Facility *
          </label>
          <input
            id="company"
            name="company"
            type="text"
            required
            autoComplete="organization"
            className={fieldClass}
            placeholder={distributor ? "Your company name" : "Clinic, gym or research lab"}
          />
        </div>

        <div>
          <label htmlFor="country" className={labelClass}>
            Country / Region *
          </label>
          <CountryPicker />
        </div>
        <div>
          <label htmlFor="productInterest" className={labelClass}>Product Interest</label>
          <select id="productInterest" name="productInterest" defaultValue="" className={fieldClass}>
            <option value="">Select product (optional)</option>
            {PRODUCTS.map(product => <option key={product}>{product}</option>)}
          </select>
        </div>
      </div>

      <div>
        <label htmlFor="message" className={labelClass}>
          {distributor ? "Markets & Distribution Experience" : "Message"}
        </label>
        <textarea
          id="message"
          name="message"
          rows={4}
          maxLength={5000}
          className={`${fieldClass} resize-y`}
          placeholder={distributor
            ? "Which markets do you cover? Tell us about your customers and the equipment you distribute."
            : "Tell us about your facility, locations and which system you want to see."}
        />
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400"
        >
          {error}
        </div>
      )}

      <span className="block text-xs leading-relaxed text-[var(--text-muted)]">
        We use your details to respond to your request.{" "}
        <Link href="/privacy" className="underline underline-offset-2 hover:text-white">Privacy Policy</Link>
      </span>

      <button
        type="submit"
        disabled={isPending}
        className="group relative inline-flex w-full items-center justify-center gap-2 overflow-hidden rounded-full bg-gradient-to-br from-[#0070ff] via-[var(--brand)] to-[#0050d4] px-8 py-4 text-sm font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_4px_20px_rgba(0,102,255,0.28)] transition-[transform,box-shadow,filter] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_10px_36px_rgba(0,102,255,0.42)] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0 disabled:hover:brightness-100"
      >
        {isPending ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            Sending...
          </>
        ) : (
          submitLabel || (distributor ? "Submit Application" : "Send Inquiry")
        )}
      </button>
    </form>
  );
}
