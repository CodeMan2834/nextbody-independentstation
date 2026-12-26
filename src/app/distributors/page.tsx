import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowRight } from "lucide-react";
import { InquiryForm } from "@/components/contact/InquiryForm";
import { RichText } from "@/components/shared/RichText";
import { PRODUCT_LIST } from "@/lib/products";
import page from "../../../content/distributors.json";

const { application, seo } = page;

export const metadata: Metadata = {
  title: { absolute: seo.title },
  description: seo.description,
  alternates: { canonical: "/distributors" },
  openGraph: {
    type: "website",
    siteName: "NEXBODY",
    locale: "en",
    url: "/distributors",
    title: seo.title,
    description: seo.description,
    images: [seo.image],
  },
  twitter: {
    card: "summary_large_image",
    title: seo.title,
    description: seo.description,
    images: [seo.image],
  },
};

export default function DistributorsPage() {
  return (
    <div data-typography-module="contact" className="page-shell relative z-10">
      <div className="container-site grid grid-cols-1 items-start gap-y-8 [overflow-wrap:anywhere] lg:grid-cols-[minmax(0,4fr)_minmax(36.5rem,5fr)] lg:grid-rows-[auto_1fr] lg:gap-x-12 xl:gap-x-20">
        <header className="lg:pt-5">
          <p className="eyebrow text-xs font-semibold tracking-[0.16em] text-[var(--brand-accent)] uppercase">
            {page.eyebrow}
          </p>
          <h1 className="mt-4 font-semibold tracking-[-0.035em] text-balance">{page.title}</h1>
          <RichText body={page.intro} className="mt-5 leading-relaxed text-[var(--text-muted)]" />
          <a
            href="#apply"
            className="site-cta mt-5 inline-flex min-h-11 items-center gap-2 font-medium text-[var(--brand-accent)] lg:hidden"
          >
            {application.jumpLabel}
            <ArrowDown size={16} aria-hidden="true" />
          </a>
          <div className="relative mt-4 aspect-video overflow-hidden rounded-xl lg:mt-8">
            <Image
              src={page.image}
              alt={page.imageAlt}
              fill
              preload
              sizes="(min-width: 1200px) 476px, (min-width: 1024px) 42vw, 100vw"
              className="object-contain"
            />
          </div>
        </header>

        <section
          id="apply"
          tabIndex={-1}
          aria-labelledby="application-title"
          className="glass min-w-0 scroll-mt-[calc(var(--header-height)+1rem)] rounded-2xl border border-[var(--surface-border)] p-5 sm:p-8 lg:col-start-2 lg:row-span-2 lg:row-start-1"
        >
          <h2 id="application-title" className="font-semibold tracking-[-0.025em]">
            {application.title}
          </h2>
          <RichText body={application.intro} className="mt-3 mb-7 leading-relaxed text-[var(--text-muted)]" />
          <InquiryForm distributor submitLabel={application.submitLabel} />
        </section>

        <nav aria-label={page.productsLabel} className="lg:col-start-1 lg:row-start-2">
          <p className="mb-3 font-medium">{page.productsLabel}</p>
          {PRODUCT_LIST.map((product) => (
            <Link
              key={product.slug}
              href={`/products/${product.slug}`}
              className="flex items-center justify-between gap-3 border-t border-[var(--surface-border)] py-4 hover:text-[var(--brand-accent)]"
            >
              <span>
                <span className="block font-semibold">{product.shortName}</span>
                <span className="mt-1 block text-sm text-[var(--text-muted)]">{product.category}</span>
              </span>
              <ArrowRight size={18} aria-hidden="true" className="shrink-0 text-[var(--brand-accent)]" />
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
