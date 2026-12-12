import { Accessor, createSignal, onMount } from "solid-js";
import {
  computePerformanceTier,
  evaluateAppCompatibility,
  isSoftwareRendererName,
  type ApiSupportStatus,
  type AppCompatibilityReport,
  type GpuTelemetry,
  type NetworkConstraint,
  type PerformanceTier,
} from "../lib/gpuCompatibility.ts";

export {
  computePerformanceTier,
  evaluateAppCompatibility,
  type ApiSupportStatus,
  type AppCompatibilityReport,
  type GpuTelemetry,
  type PerformanceTier,
};

const INITIAL_TELEMETRY: GpuTelemetry = {
  tier: "high",
  tierReason: "Probing graphics subsystem…",
  probing: true,
  isHardwareAccelerated: true,
  isSoftwareRenderer: false,
  webgl: {
    status: "checking",
    version: "None",
    vendor: "Probing…",
    renderer: "Probing…",
    maxTextureSize: null,
    maxSamples: null,
  },
  webgpu: {
    status: "checking",
    available: false,
    adapterInfo: "Probing…",
    isFallbackAdapter: false,
  },
  frameBudget: {
    measured: false,
    avgFrameMs: null,
    estimatedFps: null,
    slowFrameRatio: null,
  },
  runtime: {
    crossOriginIsolated: false,
    sharedArrayBuffer: false,
    hardwareConcurrency: null,
    deviceMemoryGb: null,
  },
};

function getNetworkConstraint(): NetworkConstraint | undefined {
  return (navigator as Navigator & { connection?: NetworkConstraint })
    .connection;
}

/**
 * Probes WebGL2/WebGL1, WebGPU, runtime isolation, and frame-rate budget
 * using standard browser APIs to power the WebGPU Debugger and per-app
 * GPU compatibility warnings.
 */
export function usePerformanceTier(): [Accessor<GpuTelemetry>] {
  const [telemetry, setTelemetry] =
    createSignal<GpuTelemetry>(INITIAL_TELEMETRY);

  onMount(async () => {
    const webgl = probeWebGl();
    const runtime = probeRuntime();
    const connection = getNetworkConstraint();

    // Start with synchronous WebGL + runtime results while async probes run
    const initialTier = computePerformanceTier(
      webgl,
      INITIAL_TELEMETRY.webgpu,
      INITIAL_TELEMETRY.frameBudget,
      connection,
    );
    setTelemetry((prev) => ({
      ...prev,
      webgl,
      runtime,
      isHardwareAccelerated: initialTier.isHardwareAccelerated,
      isSoftwareRenderer: initialTier.isSoftwareRenderer,
      tier: initialTier.tier,
      tierReason: initialTier.reason,
    }));

    const [webgpu, frameBudget] = await Promise.all([
      probeWebGpu(),
      measureFrameBudget(),
    ]);

    const finalResult = computePerformanceTier(
      webgl,
      webgpu,
      frameBudget,
      connection,
    );

    setTelemetry({
      tier: finalResult.tier,
      tierReason: finalResult.reason,
      probing: false,
      isHardwareAccelerated: finalResult.isHardwareAccelerated,
      isSoftwareRenderer: finalResult.isSoftwareRenderer,
      webgl,
      webgpu,
      frameBudget,
      runtime,
    });
  });

  return [telemetry];
}

function probeRuntime(): GpuTelemetry["runtime"] {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    crossOriginIsolated: Boolean(window.crossOriginIsolated),
    sharedArrayBuffer: typeof SharedArrayBuffer !== "undefined",
    hardwareConcurrency: nav.hardwareConcurrency ?? null,
    deviceMemoryGb: nav.deviceMemory ?? null,
  };
}

function probeWebGl(): GpuTelemetry["webgl"] {
  try {
    const canvas = document.createElement("canvas");
    const gl2 = canvas.getContext("webgl2") as WebGL2RenderingContext | null;
    const gl =
      gl2 ??
      ((canvas.getContext("webgl") ??
        canvas.getContext(
          "experimental-webgl",
        )) as WebGLRenderingContext | null);

    if (!gl) {
      return {
        status: "unavailable",
        version: "None",
        vendor: "Unavailable",
        renderer: "No WebGL context available",
        maxTextureSize: null,
        maxSamples: null,
      };
    }

    const version = gl2 ? "WebGL 2.0" : "WebGL 1.0";
    const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
    const vendor = debugInfo
      ? (gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) as string)
      : (gl.getParameter(gl.VENDOR) as string);
    const renderer = debugInfo
      ? (gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) as string)
      : (gl.getParameter(gl.RENDERER) as string);

    const maxTextureSize =
      (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) ?? null;
    const maxSamples = gl2
      ? ((gl2.getParameter(gl2.MAX_SAMPLES) as number) ?? null)
      : null;

    const isSoftware = isSoftwareRendererName(renderer);

    return {
      status: isSoftware ? "software" : "hardware",
      version,
      vendor: vendor || "Unknown Vendor",
      renderer: renderer || "Masked WebGL Renderer",
      maxTextureSize,
      maxSamples,
    };
  } catch {
    return {
      status: "unavailable",
      version: "None",
      vendor: "Error",
      renderer: "WebGL probe blocked",
      maxTextureSize: null,
      maxSamples: null,
    };
  }
}

async function probeWebGpu(): Promise<GpuTelemetry["webgpu"]> {
  const nav = navigator as Navigator & {
    gpu?: {
      requestAdapter: (options?: {
        powerPreference?: "high-performance" | "low-power";
      }) => Promise<{
        info?: {
          vendor?: string;
          architecture?: string;
          device?: string;
          description?: string;
          isFallbackAdapter?: boolean;
        };
        isFallbackAdapter?: boolean;
      } | null>;
    };
  };

  if (!nav.gpu || typeof nav.gpu.requestAdapter !== "function") {
    return {
      status: "unavailable",
      available: false,
      adapterInfo: "navigator.gpu not exposed by browser",
      isFallbackAdapter: false,
    };
  }

  try {
    const adapter = await nav.gpu.requestAdapter({
      powerPreference: "high-performance",
    });

    if (!adapter) {
      return {
        status: "unavailable",
        available: false,
        adapterInfo: "No WebGPU adapter returned (GPU may be blocklisted)",
        isFallbackAdapter: false,
      };
    }

    const info = adapter.info;
    const isFallback = Boolean(
      info?.isFallbackAdapter ?? adapter.isFallbackAdapter,
    );
    const parts = [
      info?.description,
      info?.device,
      info?.vendor,
      info?.architecture ? `(${info.architecture})` : undefined,
    ].filter(Boolean);

    const adapterLabel =
      parts.length > 0 ? parts.join(" · ") : "WebGPU Hardware Adapter";
    const isSoftware = isFallback || isSoftwareRendererName(adapterLabel);

    return {
      status: isSoftware ? "software" : "hardware",
      available: !isSoftware,
      adapterInfo: adapterLabel,
      isFallbackAdapter: isSoftware,
    };
  } catch {
    return {
      status: "unavailable",
      available: false,
      adapterInfo: "Adapter request rejected",
      isFallbackAdapter: false,
    };
  }
}

function measureFrameBudget(): Promise<GpuTelemetry["frameBudget"]> {
  return new Promise((resolve) => {
    if (!window.performance || !performance.now || document.hidden) {
      resolve({
        measured: false,
        avgFrameMs: null,
        estimatedFps: null,
        slowFrameRatio: null,
      });
      return;
    }

    const FRAME_BUDGET = 16.67; // 60fps target in ms
    const SAMPLE_COUNT = 24;
    let samples = 0;
    let slowFrames = 0;
    let totalDelta = 0;
    let lastTime = performance.now();

    const failSafe = window.setTimeout(() => {
      resolve({
        measured: false,
        avgFrameMs: null,
        estimatedFps: null,
        slowFrameRatio: null,
      });
    }, 1500);

    function tick(now: number) {
      const delta = now - lastTime;
      lastTime = now;

      if (samples > 0) {
        totalDelta += delta;
        if (delta > FRAME_BUDGET * 1.5) {
          slowFrames++;
        }
      }

      samples++;

      if (samples > SAMPLE_COUNT) {
        window.clearTimeout(failSafe);
        const avgFrameMs = totalDelta / SAMPLE_COUNT;
        const estimatedFps = Math.min(
          144,
          Math.round(1000 / Math.max(1, avgFrameMs)),
        );
        const slowFrameRatio = slowFrames / SAMPLE_COUNT;
        resolve({
          measured: true,
          avgFrameMs,
          estimatedFps,
          slowFrameRatio,
        });
        return;
      }

      requestAnimationFrame(tick);
    }

    requestAnimationFrame(tick);
  });
}
