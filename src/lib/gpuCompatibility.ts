import type { App } from "../types/content.ts";

export type PerformanceTier = "high" | "medium" | "low";

export type ApiSupportStatus =
  "checking" | "hardware" | "software" | "unavailable";

export interface GpuTelemetry {
  tier: PerformanceTier;
  tierReason: string;
  probing: boolean;
  /** True when WebGL2/WebGPU is backed by a real hardware GPU rather than a CPU rasterizer. */
  isHardwareAccelerated: boolean;
  /** True when a known software rasterizer (SwiftShader, LLVMpipe, Basic Render Driver) is active. */
  isSoftwareRenderer: boolean;
  webgl: {
    status: ApiSupportStatus;
    version: "WebGL 2.0" | "WebGL 1.0" | "None";
    vendor: string;
    renderer: string;
    maxTextureSize: number | null;
    maxSamples: number | null;
  };
  webgpu: {
    status: ApiSupportStatus;
    available: boolean;
    adapterInfo: string;
    isFallbackAdapter: boolean;
  };
  frameBudget: {
    measured: boolean;
    avgFrameMs: number | null;
    estimatedFps: number | null;
    slowFrameRatio: number | null;
  };
  runtime: {
    crossOriginIsolated: boolean;
    sharedArrayBuffer: boolean;
    hardwareConcurrency: number | null;
    deviceMemoryGb: number | null;
  };
}

export interface AppCompatibilityReport {
  app: App;
  engineLabel: string;
  gpuRequirement: "webgpu" | "webgl2" | "wasm-cpu";
  status: "optimal" | "warning" | "critical";
  badgeText: string;
  detail: string;
}

export interface NetworkConstraint {
  saveData?: boolean;
  effectiveType?: string;
}

export const SOFTWARE_RENDERER_PATTERN =
  /swiftshader|llvmpipe|softpipe|software|microsoft basic render|mesa offscreen/i;

export function isSoftwareRendererName(name: string): boolean {
  return SOFTWARE_RENDERER_PATTERN.test(name);
}

export function computePerformanceTier(
  webgl: GpuTelemetry["webgl"],
  webgpu: GpuTelemetry["webgpu"],
  frameBudget: GpuTelemetry["frameBudget"],
  connection?: NetworkConstraint,
): {
  tier: PerformanceTier;
  reason: string;
  isHardwareAccelerated: boolean;
  isSoftwareRenderer: boolean;
} {
  const isSoftware =
    webgl.status === "software" ||
    webgpu.status === "software" ||
    isSoftwareRendererName(webgl.renderer);

  const hasHardwareWebGl = webgl.status === "hardware";
  const hasHardwareWebGpu = webgpu.status === "hardware";
  const isHardwareAccelerated =
    !isSoftware && (hasHardwareWebGl || hasHardwareWebGpu);

  if (isSoftware) {
    return {
      tier: "low",
      reason: `Software rasterizer detected (${webgl.renderer}). Browser cannot see hardware GPU.`,
      isHardwareAccelerated: false,
      isSoftwareRenderer: true,
    };
  }

  if (webgl.status === "unavailable" && webgpu.status === "unavailable") {
    return {
      tier: "low",
      reason: "Neither WebGL nor WebGPU contexts could be initialized.",
      isHardwareAccelerated: false,
      isSoftwareRenderer: false,
    };
  }

  if (connection) {
    if (
      connection.saveData ||
      connection.effectiveType === "slow-2g" ||
      connection.effectiveType === "2g"
    ) {
      return {
        tier: "low",
        reason: "Data-saver or 2G connection constraint active.",
        isHardwareAccelerated,
        isSoftwareRenderer: false,
      };
    }
    if (connection.effectiveType === "3g") {
      return {
        tier: "medium",
        reason: "Hardware GPU active, but constrained by 3G network bandwidth.",
        isHardwareAccelerated,
        isSoftwareRenderer: false,
      };
    }
  }

  if (frameBudget.measured && (frameBudget.slowFrameRatio ?? 0) > 0.3) {
    return {
      tier: "medium",
      reason: `Hardware GPU active, but ${(frameBudget.slowFrameRatio! * 100).toFixed(0)}% of sampled frames missed the 16.7ms (60fps) budget.`,
      isHardwareAccelerated,
      isSoftwareRenderer: false,
    };
  }

  if (webgpu.status === "unavailable" && hasHardwareWebGl) {
    return {
      tier: "medium",
      reason:
        "Hardware WebGL 2.0 active; WebGPU API unavailable in this browser.",
      isHardwareAccelerated: true,
      isSoftwareRenderer: false,
    };
  }

  return {
    tier: "high",
    reason: "Hardware GPU acceleration verified across graphics pipelines.",
    isHardwareAccelerated: true,
    isSoftwareRenderer: false,
  };
}

/**
 * Evaluates how a given app from `content.json` will perform on the user's
 * current browser & GPU setup.
 */
export function evaluateAppCompatibility(
  app: App,
  telemetry: GpuTelemetry,
): AppCompatibilityReport {
  const tags = (app.tags ?? []).map((t) => t.toLowerCase());
  const isGodot = tags.includes("godot");
  const isWebGpu = tags.includes("webgpu");
  const isWebGl = tags.includes("webgl") || isGodot || app.category === "games";

  if (isWebGpu) {
    if (telemetry.webgpu.status === "hardware") {
      return {
        app,
        engineLabel: "WebGPU Pipeline",
        gpuRequirement: "webgpu",
        status: "optimal",
        badgeText: "WebGPU Ready",
        detail: "Hardware WebGPU adapter verified.",
      };
    }
    if (telemetry.webgpu.status === "software") {
      return {
        app,
        engineLabel: "WebGPU Pipeline",
        gpuRequirement: "webgpu",
        status: "critical",
        badgeText: "CPU Fallback",
        detail:
          "WebGPU is running on a software fallback adapter. Enable hardware acceleration.",
      };
    }
    return {
      app,
      engineLabel: "WebGPU Pipeline",
      gpuRequirement: "webgpu",
      status: "critical",
      badgeText: "No WebGPU",
      detail:
        "navigator.gpu adapter unavailable. Requires a WebGPU-enabled browser with GPU acceleration.",
    };
  }

  if (isWebGl) {
    const engineLabel = isGodot
      ? "Godot 4 · WebGL 2.0 + 4x MSAA"
      : "WebGL 2.0 Pipeline";

    if (telemetry.webgl.status === "software" || telemetry.isSoftwareRenderer) {
      return {
        app,
        engineLabel,
        gpuRequirement: "webgl2",
        status: "critical",
        badgeText: "CPU Fallback",
        detail:
          "Browser is using a CPU software rasterizer (SwiftShader/LLVMpipe). Godot procedural polygon draw calls + 4x MSAA will severely lag.",
      };
    }

    if (
      telemetry.webgl.status === "unavailable" ||
      telemetry.webgl.version !== "WebGL 2.0"
    ) {
      return {
        app,
        engineLabel,
        gpuRequirement: "webgl2",
        status: "critical",
        badgeText: "No WebGL 2.0",
        detail:
          "Godot 4 Compatibility exports require a hardware-accelerated WebGL 2.0 context.",
      };
    }

    if (
      telemetry.tier === "medium" &&
      (telemetry.frameBudget.slowFrameRatio ?? 0) > 0.3
    ) {
      return {
        app,
        engineLabel,
        gpuRequirement: "webgl2",
        status: "warning",
        badgeText: "Frame Drops",
        detail:
          "Hardware WebGL 2.0 detected, but main-thread frame pacing is below 60 FPS.",
      };
    }

    return {
      app,
      engineLabel,
      gpuRequirement: "webgl2",
      status: "optimal",
      badgeText: "GPU Ready",
      detail: "Hardware WebGL 2.0 + MSAA acceleration verified for Godot 4.",
    };
  }

  // Non-GPU intensive apps (e.g. React + Rust/WASM tools)
  return {
    app,
    engineLabel: tags.includes("wasm") ? "Rust / WASM + DOM" : "Standard Web",
    gpuRequirement: "wasm-cpu",
    status: "optimal",
    badgeText: "Nominal",
    detail:
      "CPU/WASM bound — runs smoothly even without dedicated GPU acceleration.",
  };
}
