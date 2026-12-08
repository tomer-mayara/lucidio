/**
 * The configuration of the OpenTelemetry Collector for the manual check
 * (plan of the policy file and the OTEL records, item 7):
 *
 * - The OTLP receiver, with HTTP only, on port 4318 of each address of the
 *   container. Docker publishes the port only on 127.0.0.1 of the laptop.
 * - The extension `bearertokenauth`: each request must have the header
 *   `Authorization: Bearer <key>`. The key comes from the environment
 *   variable `LUCIDIO_COLLECTOR_KEY` of the container, so that no file has it.
 * - The file exporter: one line of OTLP JSON for each export, in the folder
 *   `/lucidio/output` of the container.
 */
export class CollectorConfig {
  /** The environment variable of the container that has the key. */
  static readonly keyVariable = "LUCIDIO_COLLECTOR_KEY";
  /** The folder of the container that has the configuration and the output. */
  static readonly folder = "/lucidio";
  /** The name of the configuration file in the folder. */
  static readonly configFile = "collector.yaml";
  /** The folder of the output in the folder. Only the Collector writes to it. */
  static readonly outputFolder = "output";
  /** The path of the configuration in the container. */
  static readonly configPath = `${CollectorConfig.folder}/${CollectorConfig.configFile}`;
  /** The path of the file of the file exporter in the container. */
  static readonly outputPath = `${CollectorConfig.folder}/${CollectorConfig.outputFolder}/records.jsonl`;
  /** The port of OTLP/HTTP in the container. */
  static readonly port = 4318;

  /** The YAML text of the configuration. It has the name of the key variable, never the key. */
  static text(): string {
    return [
      "receivers:",
      "  otlp:",
      "    protocols:",
      "      http:",
      `        endpoint: 0.0.0.0:${CollectorConfig.port}`,
      "        auth:",
      "          authenticator: bearertokenauth",
      "extensions:",
      "  bearertokenauth:",
      "    scheme: Bearer",
      `    token: \${env:${CollectorConfig.keyVariable}}`,
      "exporters:",
      "  file:",
      `    path: ${CollectorConfig.outputPath}`,
      "    format: json",
      "service:",
      "  extensions: [bearertokenauth]",
      "  pipelines:",
      "    logs:",
      "      receivers: [otlp]",
      "      exporters: [file]",
      "",
    ].join("\n");
  }
}
