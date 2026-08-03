type Labels = Record<string, string>;

const startedAt = Date.now();
const counters = new Map<string, number>();
const gauges = new Map<string, number>();
const histograms = new Map<string, { count: number; sum: number; buckets: number[] }>();
const LATENCY_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5];
const ALLOWED_LABELS = new Set(["method", "route", "status", "event", "reason", "version"]);

function key(name: string, labels: Labels = {}): string {
  const safe = Object.entries(labels)
    .filter(([label]) => ALLOWED_LABELS.has(label))
    .sort(([a], [b]) => a.localeCompare(b));
  return `${name}|${safe.map(([label, value]) => `${label}=${value.slice(0, 80)}`).join(",")}`;
}

export function increment(name: string, labels?: Labels, value = 1): void {
  const metric = key(name, labels);
  counters.set(metric, (counters.get(metric) ?? 0) + value);
}

export function gauge(name: string, value: number, labels?: Labels): void {
  gauges.set(key(name, labels), Number.isFinite(value) ? value : 0);
}

export function observe(name: string, seconds: number, labels?: Labels): void {
  const metric = key(name, labels);
  const current = histograms.get(metric) ?? {
    count: 0,
    sum: 0,
    buckets: LATENCY_BUCKETS.map(() => 0),
  };
  current.count += 1;
  current.sum += seconds;
  LATENCY_BUCKETS.forEach((limit, index) => {
    if (seconds <= limit) current.buckets[index] = (current.buckets[index] ?? 0) + 1;
  });
  histograms.set(metric, current);
}

function parseMetricKey(metric: string): { name: string; labels: string } {
  const [name, raw = ""] = metric.split("|", 2);
  const labels = raw
    ? `{${raw
        .split(",")
        .map((part) => {
          const index = part.indexOf("=");
          return `${part.slice(0, index)}="${part
            .slice(index + 1)
            .replaceAll("\\", "\\\\")
            .replaceAll('"', '\\"')}"`;
        })
        .join(",")}}`
    : "";
  return { name: name ?? "orrbit_unknown_metric", labels };
}

export function renderPrometheus(): string {
  const lines = [`orrbit_backend_uptime_seconds ${Math.floor((Date.now() - startedAt) / 1000)}`];
  for (const [metric, value] of counters) {
    const { name, labels } = parseMetricKey(metric);
    lines.push(`${name}${labels} ${value}`);
  }
  for (const [metric, value] of gauges) {
    const { name, labels } = parseMetricKey(metric);
    lines.push(`${name}${labels} ${value}`);
  }
  for (const [metric, value] of histograms) {
    const { name, labels } = parseMetricKey(metric);
    LATENCY_BUCKETS.forEach((limit, index) => {
      const bucketLabels = labels ? `${labels.slice(0, -1)},le="${limit}"}` : `{le="${limit}"}`;
      lines.push(`${name}_bucket${bucketLabels} ${value.buckets[index]}`);
    });
    const infLabels = labels ? `${labels.slice(0, -1)},le="+Inf"}` : '{le="+Inf"}';
    lines.push(`${name}_bucket${infLabels} ${value.count}`);
    lines.push(`${name}_sum${labels} ${value.sum}`);
    lines.push(`${name}_count${labels} ${value.count}`);
  }
  return `${lines.join("\n")}\n`;
}

export function metricSnapshot(): {
  uptimeSeconds: number;
  counters: Record<string, number>;
  gauges: Record<string, number>;
} {
  return {
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    counters: Object.fromEntries(counters),
    gauges: Object.fromEntries(gauges),
  };
}
