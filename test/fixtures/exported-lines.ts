import type { CaptureRecord } from "../../src/lucidio-app/audit-log/capture-record.ts";
import { OtlpLogExporter } from "../../src/lucidio-app/audit-log/otlp-log-exporter.ts";
import { FakeLogTransport } from "./fake-log-transport.ts";
import { OtlpLogsJson, type OtlpRecord } from "./otlp-logs-json.ts";

/** The OTEL records that the exporter of the app makes of capture lines. */
export class ExportedLines {
  /** A fake run of the app, and a fake address of OTEL. */
  private static readonly run = { id: "00000000-0000-4000-8000-0000000e0006", appVersion: "0.2.0" };
  private static readonly otel = { logsEndpoint: "https://otel.example.com/v1/logs", headers: {} };

  /** The record of each line, in their order. The exporter sends the lines in one request to a fake transport. */
  static async records(lines: readonly CaptureRecord[]): Promise<readonly OtlpRecord[]> {
    const transport = new FakeLogTransport();
    const batch = { run: ExportedLines.run, lines: lines.map((line) => JSON.stringify(line)) };
    await new OtlpLogExporter(transport, ExportedLines.run.appVersion).export(ExportedLines.otel, batch, new AbortController().signal);
    const [request] = transport.requests;
    if (request === undefined) throw new Error("The exporter sent no request");
    return OtlpLogsJson.fromGzip(request.body).records;
  }
}
