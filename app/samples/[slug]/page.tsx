import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SAMPLE_REPORTS, getSampleReport } from "@/lib/sample-reports";
import RunReport from "../../components/RunReport";
import { ReportHeader } from "../../components/report-parts";
import styles from "../../page.module.css";

// Only the three bundled sample slugs exist. Anything else is a 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return SAMPLE_REPORTS.map((s) => ({ slug: s.slug }));
}

export async function generateMetadata(props: PageProps<"/samples/[slug]">): Promise<Metadata> {
  const { slug } = await props.params;
  const sample = getSampleReport(slug);
  return { title: sample ? `${sample.title} sample report · First Contact` : "First Contact" };
}

export default async function SamplePage(props: PageProps<"/samples/[slug]">) {
  const { slug } = await props.params;
  const sample = getSampleReport(slug);
  if (!sample) notFound();
  return (
    <main className={styles.page}>
      <ReportHeader
        crumbs={[{ label: "Benchmark", href: "/" }, { label: "Sample reports", href: "/#samples" }, { label: sample.title }]}
        actions={
          <>
            <span className={styles.sampleBadge}>Real {sample.agentModel} run · No sign-in required</span>
            <Link href={`/?url=${encodeURIComponent(sample.docsUrl)}`} className={styles.button}>
              Run this URL live
            </Link>
          </>
        }
      />
      <RunReport run={sample.run} />
    </main>
  );
}
