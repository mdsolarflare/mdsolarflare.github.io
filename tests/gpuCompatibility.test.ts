import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computePerformanceTier,
  evaluateAppCompatibility,
  isSoftwareRendererName,
  type GpuTelemetry,
} from "../src/lib/gpuCompatibility.ts";
import type { App } from "../src/types/content.ts";

function makeTelemetry(overrides: Partial<GpuTelemetry> = {}): GpuTelemetry {
  return {
    tier: "high",
    tierReason: "Hardware GPU acceleration verified across graphics pipelines.",
    probing: false,
    isHardwareAccelerated: true,
    isSoftwareRenderer: false,
    webgl: {
      status: "hardware",
      version: "WebGL 2.0",
      vendor: "NVIDIA",
      renderer: "ANGLE (NVIDIA GeForce RTX 4080)",
      maxTextureSize: 16384,
      maxSamples: 8,
    },
    webgpu: {
      status: "hardware",
      available: true,
      adapterInfo: "NVIDIA GeForce RTX 4080",
      isFallbackAdapter: false,
    },
    frameBudget: {
      measured: true,
      avgFrameMs: 16.6,
      estimatedFps: 60,
      slowFrameRatio: 0,
    },
    runtime: {
      crossOriginIsolated: false,
      sharedArrayBuffer: false,
      hardwareConcurrency: 8,
      deviceMemoryGb: 8,
    },
    ...overrides,
  };
}

function makeApp(overrides: Partial<App> = {}): App {
  return {
    id: "sample",
    name: "Sample App",
    tagline: "Test app",
    category: "tools",
    status: "live",
    icon: "/icons/taskman.svg",
    accent: "#ffd43b",
    launchUrl: "https://example.com",
    ...overrides,
  };
}

describe("isSoftwareRendererName", () => {
  it("flags known CPU software rasterizers", () => {
    assert.equal(isSoftwareRendererName("Google SwiftShader Subzero"), true);
    assert.equal(isSoftwareRendererName("llvmpipe (LLVM 17.0.6)"), true);
    assert.equal(isSoftwareRendererName("Microsoft Basic Render Driver"), true);
    assert.equal(isSoftwareRendererName("Mesa OffScreen"), true);
  });

  it("does not flag hardware GPUs", () => {
    assert.equal(
      isSoftwareRendererName("ANGLE (Apple, Apple M3 Pro, OpenGL 4.1)"),
      false,
    );
    assert.equal(
      isSoftwareRendererName("ANGLE (NVIDIA GeForce RTX 4080 Direct3D11)"),
      false,
    );
  });
});

describe("computePerformanceTier", () => {
  it("returns high when hardware WebGL2, WebGPU, and frame pacing are healthy", () => {
    const t = makeTelemetry();
    const result = computePerformanceTier(t.webgl, t.webgpu, t.frameBudget);
    assert.equal(result.tier, "high");
    assert.equal(result.isHardwareAccelerated, true);
    assert.equal(result.isSoftwareRenderer, false);
  });

  it("returns low when WebGL uses a software rasterizer", () => {
    const t = makeTelemetry({
      webgl: {
        status: "software",
        version: "WebGL 2.0",
        vendor: "Google Inc.",
        renderer: "Google SwiftShader",
        maxTextureSize: 8192,
        maxSamples: 4,
      },
    });
    const result = computePerformanceTier(t.webgl, t.webgpu, t.frameBudget);
    assert.equal(result.tier, "low");
    assert.equal(result.isHardwareAccelerated, false);
    assert.equal(result.isSoftwareRenderer, true);
  });

  it("returns low when neither WebGL nor WebGPU is available", () => {
    const t = makeTelemetry({
      webgl: {
        status: "unavailable",
        version: "None",
        vendor: "Unavailable",
        renderer: "No WebGL context available",
        maxTextureSize: null,
        maxSamples: null,
      },
      webgpu: {
        status: "unavailable",
        available: false,
        adapterInfo: "navigator.gpu not exposed",
        isFallbackAdapter: false,
      },
    });
    const result = computePerformanceTier(t.webgl, t.webgpu, t.frameBudget);
    assert.equal(result.tier, "low");
    assert.equal(result.isHardwareAccelerated, false);
  });

  it("returns medium when hardware WebGL2 is active but WebGPU is unavailable", () => {
    const t = makeTelemetry({
      webgpu: {
        status: "unavailable",
        available: false,
        adapterInfo: "navigator.gpu not exposed",
        isFallbackAdapter: false,
      },
    });
    const result = computePerformanceTier(t.webgl, t.webgpu, t.frameBudget);
    assert.equal(result.tier, "medium");
    assert.equal(result.isHardwareAccelerated, true);
  });

  it("returns medium when >30% of frames miss the 60fps budget", () => {
    const t = makeTelemetry({
      frameBudget: {
        measured: true,
        avgFrameMs: 32,
        estimatedFps: 31,
        slowFrameRatio: 0.5,
      },
    });
    const result = computePerformanceTier(t.webgl, t.webgpu, t.frameBudget);
    assert.equal(result.tier, "medium");
  });

  it("downgrades tier for save-data and slow network connections", () => {
    const t = makeTelemetry();
    assert.equal(
      computePerformanceTier(t.webgl, t.webgpu, t.frameBudget, {
        saveData: true,
      }).tier,
      "low",
    );
    assert.equal(
      computePerformanceTier(t.webgl, t.webgpu, t.frameBudget, {
        effectiveType: "2g",
      }).tier,
      "low",
    );
    assert.equal(
      computePerformanceTier(t.webgl, t.webgpu, t.frameBudget, {
        effectiveType: "3g",
      }).tier,
      "medium",
    );
  });
});

describe("evaluateAppCompatibility", () => {
  it("evaluates WebGPU apps across hardware, software, and unavailable adapters", () => {
    const app = makeApp({
      id: "pocketpage",
      category: "experiments",
      tags: ["WebGPU"],
    });

    assert.equal(
      evaluateAppCompatibility(app, makeTelemetry()).status,
      "optimal",
    );

    const swReport = evaluateAppCompatibility(
      app,
      makeTelemetry({
        webgpu: {
          status: "software",
          available: false,
          adapterInfo: "SwiftShader",
          isFallbackAdapter: true,
        },
      }),
    );
    assert.equal(swReport.status, "critical");
    assert.equal(swReport.badgeText, "CPU Fallback");

    const missingReport = evaluateAppCompatibility(
      app,
      makeTelemetry({
        webgpu: {
          status: "unavailable",
          available: false,
          adapterInfo: "none",
          isFallbackAdapter: false,
        },
      }),
    );
    assert.equal(missingReport.status, "critical");
    assert.equal(missingReport.badgeText, "No WebGPU");
  });

  it("evaluates Godot/WebGL games across healthy, software, missing WebGL2, and frame drops", () => {
    const game = makeApp({
      id: "vector-chess",
      category: "games",
      tags: ["Godot", "WebGL", "WASM"],
    });

    const ok = evaluateAppCompatibility(game, makeTelemetry());
    assert.equal(ok.status, "optimal");
    assert.equal(ok.badgeText, "GPU Ready");
    assert.match(ok.engineLabel, /Godot 4/);

    const sw = evaluateAppCompatibility(
      game,
      makeTelemetry({
        tier: "low",
        isHardwareAccelerated: false,
        isSoftwareRenderer: true,
        webgl: {
          status: "software",
          version: "WebGL 2.0",
          vendor: "Google",
          renderer: "SwiftShader",
          maxTextureSize: 8192,
          maxSamples: 4,
        },
      }),
    );
    assert.equal(sw.status, "critical");
    assert.equal(sw.badgeText, "CPU Fallback");

    const webgl1 = evaluateAppCompatibility(
      game,
      makeTelemetry({
        webgl: {
          status: "hardware",
          version: "WebGL 1.0",
          vendor: "Test",
          renderer: "Test GPU",
          maxTextureSize: 4096,
          maxSamples: null,
        },
      }),
    );
    assert.equal(webgl1.status, "critical");
    assert.equal(webgl1.badgeText, "No WebGL 2.0");

    const drops = evaluateAppCompatibility(
      game,
      makeTelemetry({
        tier: "medium",
        frameBudget: {
          measured: true,
          avgFrameMs: 35,
          estimatedFps: 29,
          slowFrameRatio: 0.6,
        },
      }),
    );
    assert.equal(drops.status, "warning");
    assert.equal(drops.badgeText, "Frame Drops");
  });

  it("treats non-GPU WASM/DOM tools as optimal even on low-tier software GPUs", () => {
    const tool = makeApp({
      id: "taskman",
      category: "tools",
      tags: ["React", "Rust", "WASM"],
    });

    const report = evaluateAppCompatibility(
      tool,
      makeTelemetry({
        tier: "low",
        isHardwareAccelerated: false,
        isSoftwareRenderer: true,
      }),
    );
    assert.equal(report.status, "optimal");
    assert.equal(report.gpuRequirement, "wasm-cpu");
    assert.equal(report.engineLabel, "Rust / WASM + DOM");
  });
});
