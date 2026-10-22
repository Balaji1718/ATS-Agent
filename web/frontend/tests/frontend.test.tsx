import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import React from "react";
import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { routeTree } from "../src/routeTree.gen";
import { BrandMark } from "../src/components/app-shell";
import { ScoreGauge, DimensionBar, SkillStatusBadge } from "../src/components/score";
import { FileDrop } from "../src/components/file-drop";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    Link: ({ children, to, className, activeProps, ...props }: any) => (
      <a href={typeof to === "string" ? to : "#"} className={className} {...props}>
        {typeof children === "function" ? children({ isActive: false }) : children}
      </a>
    ),
  };
});

describe("Frontend Architecture & Component Tests", () => {
  const createTestRouter = () =>
    createRouter({
      routeTree,
      context: { queryClient: new QueryClient() },
    });

  describe("TanStack Router Route Matching", () => {
    it("matches landing page route for /", () => {
      const router = createTestRouter();
      const matches = router.matchRoutes("/");
      expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
      expect(matches.at(-1)?.routeId).toBe("/");
    });

    it("matches auth page route for /auth", () => {
      const router = createTestRouter();
      const matches = router.matchRoutes("/auth");
      expect(matches.at(-1)?.routeId).toBe("/auth");
    });

    it("matches workspace route for /workspace", () => {
      const router = createTestRouter();
      const matches = router.matchRoutes("/workspace");
      expect(matches.at(-1)?.routeId).toBe("/_app/workspace");
    });

    it("matches dashboard route for /dashboard", () => {
      const router = createTestRouter();
      const matches = router.matchRoutes("/dashboard");
      expect(matches.at(-1)?.routeId).toBe("/_app/dashboard");
    });

    it("matches evidence route for /evidence", () => {
      const router = createTestRouter();
      const matches = router.matchRoutes("/evidence");
      expect(matches.at(-1)?.routeId).toBe("/_app/evidence");
    });

    it("matches AI providers configuration route", () => {
      const router = createTestRouter();
      const matches = router.matchRoutes("/settings/providers");
      expect(matches.at(-1)?.routeId).toBe("/_app/settings/providers");
    });
  });

  describe("BrandMark Component", () => {
    it("renders branding with title and deterministic engine sublabel", () => {
      render(<BrandMark />);
      expect(screen.getByText("ATS Resume Studio")).toBeInTheDocument();
      expect(screen.getByText("Deterministic Engine")).toBeInTheDocument();
    });

    it("renders compact mode without sublabels", () => {
      render(<BrandMark compact />);
      expect(screen.queryByText("Deterministic Engine")).not.toBeInTheDocument();
    });
  });

  describe("Score Components", () => {
    it("renders ScoreGauge with clamped score and accessible text", () => {
      render(<ScoreGauge score={87.6} label="Overall Match" sublabel="Strong match" />);

      expect(screen.getByRole("img", { name: /Overall Match: 88 out of 100/i })).toBeInTheDocument();
      expect(screen.getByText("88")).toBeInTheDocument();
      expect(screen.getByText("Overall Match")).toBeInTheDocument();
      expect(screen.getByText("Strong match")).toBeInTheDocument();
    });

    it("renders DimensionBar with progressbar and contribution points", () => {
      render(
        <DimensionBar
          label="Core Skills"
          score={92}
          weight={0.3}
          contribution={27.6}
          rationale="Matched 8 of 9 required skills"
        />
      );

      expect(screen.getByText("Core Skills")).toBeInTheDocument();
      expect(screen.getByText(/weight 30% · \+27\.6 pts/i)).toBeInTheDocument();
      expect(screen.getByRole("progressbar", { name: "Core Skills" })).toHaveAttribute("aria-valuenow", "92");
      expect(screen.getByText("Matched 8 of 9 required skills")).toBeInTheDocument();
    });

    it("renders SkillStatusBadge with appropriate status variants", () => {
      const { rerender } = render(<SkillStatusBadge status="matched" />);
      expect(screen.getByText("Matched")).toBeInTheDocument();

      rerender(<SkillStatusBadge status="missing" />);
      expect(screen.getByText("Missing")).toBeInTheDocument();

      rerender(<SkillStatusBadge status="partial" />);
      expect(screen.getByText("Partial")).toBeInTheDocument();
    });
  });

  describe("FileDrop Component", () => {
    it("renders file upload dropzone with labels and hints", () => {
      const onChange = vi.fn();
      render(
        <FileDrop
          accept=".pdf,.docx,.tex"
          label="Drop your resume here"
          hint="Supports PDF, DOCX, and LaTeX (.tex)"
          value={null}
          onChange={onChange}
        />
      );

      expect(screen.getByText("Drop your resume here")).toBeInTheDocument();
      expect(screen.getByText("Supports PDF, DOCX, and LaTeX (.tex)")).toBeInTheDocument();
    });
  });
});
