import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { dashboardApi, type DashboardReport } from "../api/dashboard";
import Home from "./home";

vi.mock("../api/dashboard", () => ({
  dashboardApi: { get: vi.fn() },
}));

function report(overrides: Partial<DashboardReport> = {}): DashboardReport {
  return {
    generatedAt: "2026-12-01T10:00:00.000Z",
    periodDays: 30,
    summary: {
      totalDesignSystems: 2,
      requiringAttention: 1,
      generatedRuns: 14,
      successRate: 92.5,
      failedRuns: 1,
      medianDurationMs: 45_000,
      p95DurationMs: 120_000,
      publicationSuccessRate: null,
    },
    designSystems: [
      {
        id: "ds-1",
        name: "Acme Tokens",
        health: "healthy",
        attentionReason: null,
        latestStatus: null,
        latestRunAt: null,
        lastSuccessfulAt: null,
        currentVersion: "1.2.0",
        lastPublishedVersion: null,
        componentCount: 48,
        componentDelta: 2,
        warningCount: 0,
        errorCount: 0,
      },
      {
        id: "ds-2",
        name: "Beacon UI",
        health: "attention",
        attentionReason: "Last generation failed",
        latestStatus: null,
        latestRunAt: null,
        lastSuccessfulAt: null,
        currentVersion: null,
        lastPublishedVersion: null,
        componentCount: null,
        componentDelta: null,
        warningCount: null,
        errorCount: null,
      },
    ],
    generationVolume: [],
    performance: [],
    generationEfficiency: [],
    ...overrides,
  };
}

function renderHome() {
  return render(
    <MemoryRouter>
      <Home />
    </MemoryRouter>,
  );
}

describe("dashboard", () => {
  beforeEach(() => {
    vi.mocked(dashboardApi.get).mockReset();
  });

  it("renders the portfolio from the dashboard API", async () => {
    vi.mocked(dashboardApi.get).mockResolvedValue(report());

    renderHome();

    expect(screen.getByText("Loading portfolio health…")).toBeInTheDocument();
    expect(await screen.findByText("Design Systems")).toBeInTheDocument();
    expect(dashboardApi.get).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Portfolio overview")).toBeInTheDocument();
    expect(screen.getByText("Generation success")).toBeInTheDocument();
    expect(screen.getByText("92.5%")).toBeInTheDocument();
    expect(screen.getByText("Acme Tokens")).toBeInTheDocument();
    expect(screen.getByText("Beacon UI")).toBeInTheDocument();
    expect(screen.getByText("Healthy")).toBeInTheDocument();
    expect(screen.getByText("Needs attention")).toBeInTheDocument();
    expect(screen.getByText(/Last generation failed/)).toBeInTheDocument();
  });

  it("shows the empty state when there are no design systems", async () => {
    vi.mocked(dashboardApi.get).mockResolvedValue(
      report({
        designSystems: [],
        summary: {
          totalDesignSystems: 0,
          requiringAttention: 0,
          generatedRuns: 0,
          successRate: null,
          failedRuns: 0,
          medianDurationMs: null,
          p95DurationMs: null,
          publicationSuccessRate: null,
        },
      }),
    );

    renderHome();

    expect(await screen.findByText("No Design Systems")).toBeInTheDocument();
    expect(screen.queryByText("Design System Health")).not.toBeInTheDocument();
  });

  it("explains when the report cannot be loaded", async () => {
    vi.mocked(dashboardApi.get).mockRejectedValue(new Error("offline"));

    renderHome();

    expect(
      await screen.findByText("Portfolio report unavailable"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("The portfolio report could not be loaded."),
    ).toBeInTheDocument();
  });
});
