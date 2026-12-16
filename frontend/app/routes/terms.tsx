import { DashboardSection, PageHeader } from "~/bleecker";
import { AppShell } from "../components/app-shell";

// PLACEHOLDER: the final Terms of service text is owned by the product owner (issue #25-7).
// Replace this body with the approved text before any public release.
export default function TermsOfService() {
  return (
    <AppShell>
      <DashboardSection className="mx-auto w-full max-w-3xl py-6 sm:py-12">
        <PageHeader
          className="border-b border-sand/25 pb-8 dark:border-white/[0.08]"
          title="Terms of service"
        />
        <p className="text-sm text-sand/80">
          Placeholder text. The approved Terms of service will be published here.
        </p>
      </DashboardSection>
    </AppShell>
  );
}
