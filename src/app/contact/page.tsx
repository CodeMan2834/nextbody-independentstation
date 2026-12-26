import { PAGE_CONTENT } from "@/lib/page-content";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { InquiryForm } from "@/components/contact/InquiryForm";
import { siteConfig } from "@/lib/site-config";
import distributors from "../../../content/distributors.json";

export const metadata: Metadata = {
  alternates: { canonical: "/contact" },
  title: "Contact",
  description:
    "Get in touch with NEXBODY. Book a demo of Nexbody-X60, OneScan or F20.",
};

export default function ContactPage() {

  return (
    <div data-typography-module="contact" className="relative z-10 page-shell">
      <div className="container-site">
        <div className="mx-auto max-w-2xl">
          <SectionHeading
            as="h1"
            title={PAGE_CONTENT.contact.title}
            subtitle={PAGE_CONTENT.contact.intro}
          />

          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-4 text-sm">
            <Link
              href="/distributors"
              className="site-cta inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-[var(--brand-accent)]/50 bg-[var(--brand-accent)]/5 px-5 py-2.5 text-center font-medium text-[var(--brand-accent)] transition-colors hover:bg-[var(--brand-accent)]/15"
            >
              {distributors.contactLabel}
              <ArrowRight size={16} aria-hidden="true" className="shrink-0" />
            </Link>
            <a
              href={`mailto:${siteConfig.contactEmail}`}
              className="break-all text-[var(--text-muted)] underline-offset-2 hover:text-[var(--text-primary)] hover:underline"
            >
              {siteConfig.contactEmail}
            </a>
          </div>

          <div className="mt-8 rounded-2xl border border-[var(--surface-border)] glass p-5 sm:p-8">
            <InquiryForm />
          </div>
        </div>
      </div>
    </div>
  );
}
