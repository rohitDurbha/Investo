import { useEffect, useRef } from "react";
import * as echarts from "echarts/core";
import { BarChart, HeatmapChart, LineChart, ScatterChart, TreemapChart, CustomChart } from "echarts/charts";
import {
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  MarkPointComponent,
  TooltipComponent,
  VisualMapComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { useTheme, type Palette } from "../lib/theme";

echarts.use([
  LineChart,
  BarChart,
  HeatmapChart,
  ScatterChart,
  TreemapChart,
  CustomChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  MarkLineComponent,
  MarkAreaComponent,
  MarkPointComponent,
  VisualMapComponent,
  CanvasRenderer,
]);

export type OptionFn = (p: Palette) => echarts.EChartsCoreOption;

/** Shared chart chrome: recessive axes and grid, tooltips in the panel style. */
export function base(p: Palette): echarts.EChartsCoreOption {
  return {
    animationDuration: 1100,
    animationEasing: "cubicOut",
    animationDelay: (i: number) => Math.min(i * 6, 500),
    animationDurationUpdate: 520,
    animationEasingUpdate: "cubicInOut",
    textStyle: { fontFamily: "Geist Variable, system-ui, sans-serif", color: p.muted },
    grid: { left: 8, right: 12, top: 16, bottom: 8, containLabel: true },
    tooltip: {
      trigger: "axis",
      backgroundColor: p.raised,
      borderColor: p.line,
      borderWidth: 1,
      padding: [8, 10],
      textStyle: { color: p.ink, fontSize: 12 },
      axisPointer: { type: "line", lineStyle: { color: p.faint, width: 1, type: "dashed" } },
      extraCssText: "border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.25);",
    },
  };
}

export const axisX = (p: Palette, extra: object = {}) => ({
  axisLine: { lineStyle: { color: p.line } },
  axisTick: { show: false },
  axisLabel: { color: p.faint, fontSize: 11, hideOverlap: true },
  splitLine: { show: false },
  ...extra,
});

export const axisY = (p: Palette, extra: object = {}) => ({
  axisLine: { show: false },
  axisTick: { show: false },
  axisLabel: { color: p.faint, fontSize: 11 },
  splitLine: { lineStyle: { color: p.grid, type: "dashed" } },
  ...extra,
});

export default function Chart({
  option,
  height = 260,
  onClick,
  className = "",
  ariaLabel,
}: {
  option: OptionFn;
  height?: number | string;
  onClick?: (params: any) => void;
  className?: string;
  ariaLabel?: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const inst = useRef<echarts.ECharts | null>(null);
  const { p } = useTheme();
  const click = useRef(onClick);
  click.current = onClick;

  useEffect(() => {
    if (!el.current) return;
    const c = echarts.init(el.current, undefined, { renderer: "canvas" });
    inst.current = c;
    c.on("click", (e) => click.current?.(e));
    const ro = new ResizeObserver(() => c.resize({ animation: { duration: 0 } }));
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      c.dispose();
      inst.current = null;
    };
  }, []);

  useEffect(() => {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const b = base(p) as any;
    const o = option(p) as any;
    const opt = { ...b, ...o } as any;
    if (o.tooltip && !Array.isArray(o.tooltip)) opt.tooltip = { ...b.tooltip, ...o.tooltip };
    if (o.grid && !Array.isArray(o.grid)) opt.grid = { ...b.grid, ...o.grid };
    if (reduce) opt.animation = false;
    inst.current?.setOption(opt, { notMerge: false, lazyUpdate: true, replaceMerge: ["series"] });
  }, [option, p]);

  return <div ref={el} role="img" aria-label={ariaLabel} className={className} style={{ height, width: "100%" }} />;
}
