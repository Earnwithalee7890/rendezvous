#!/usr/bin/env node
import { join, resolve } from "path";
import { EventEmitter } from "events";
import { checkProperties } from "./property";
import { checkInvariants } from "./invariant";
import {
  getContractNameFromContractId,
  getFunctionsFromContractInterfaces,
  getSimnetDeployerContractsInterfaces,
  LOG_DIVIDER,
} from "./shared";
import { issueFirstClassCitizenship } from "./citizen";
import { version } from "./package.json";
import { red } from "ansicolor";
import { existsSync, readFileSync } from "fs";
import { parseArgs } from "util";
import { generateHtmlReport } from "./report";


const logger = (log: string, logLevel: "log" | "error" | "info" = "log") => {
  console[logLevel](log);
};

/**
 * Gets the manifest file name for a Clarinet project.
 * If a custom manifest exists (`Clarinet-<contract-name>.toml`), it is used.
 * Otherwise, the default `Clarinet.toml` is returned.
 * @param manifestDir The relative path to the Clarinet project directory.
 * @param targetContractName The target contract name.
 * @returns The manifest file name.
 */
export const getManifestFileName = (
  manifestDir: string,
  targetContractName: string
) => {
  const isCustomManifest = existsSync(
    resolve(manifestDir, `Clarinet-${targetContractName}.toml`)
  );

  if (isCustomManifest) {
    return `Clarinet-${targetContractName}.toml`;
  }

  return "Clarinet.toml";
};

const helpMessage = `
  rv v${version}
  
  Usage: rv <path> <contract> <type> [OPTIONS]

  Arguments:
    <path>        Path to the Clarinet project
    <contract>    Contract name to fuzz
    <type>        Test type: test | invariant

  Options:
    --seed=<n>    Seed for replay functionality
    --runs=<n>    Number of test iterations [default: 100]
    --timeout=<n> Execution timeout in milliseconds
    --dict=<f>    Path to a JSON dictionary of values
    --dial=<f>    Path to custom dialers file
    -q, --quiet   Suppress [PASS] and progression logs
    --regr        Run regression tests only
    --bail        Stop on first failure
    --html <path> Target path for visual HTML report
    -h, --help    Show this message

  Learn more: https://stacks-network.github.io/rendezvous/
  `;

export async function main() {
  const radio = new EventEmitter();

  const { positionals: positionalArgs, values: options } = parseArgs({
    allowPositionals: true,
    args: process.argv.slice(2),
    options: {
      seed: { type: "string" },
      runs: { type: "string" },
      timeout: { type: "string" },
      dict: { type: "string" },
      dial: { type: "string" },
      quiet: { type: "boolean", short: "q" },
      json: { type: "boolean" },
      bail: { type: "boolean" },
      regr: { type: "boolean" },
      html: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });

  const [manifestDir, sutContractName, type] = positionalArgs;
  const runConfig = {
    /** The relative path to the Clarinet project. */
    manifestDir: manifestDir,
    /** The target contract name. */
    sutContractName: sutContractName,
    /** The type of testing to be executed. Valid values: test, invariant. */
    type: type?.toLowerCase(),
    /** The seed to use for the replay functionality. If not provided, generates a uniform random seed. */
    seed: options.seed ? parseInt(options.seed, 10) : Math.floor(Math.random() * 0xffffffff),
    /** The number of runs to use. */
    runs: options.runs ? parseInt(options.runs, 10) : undefined,
    /** The execution timeout in milliseconds. */
    timeout: options.timeout ? parseInt(options.timeout, 10) : undefined,
    /** Optional path to a JSON fuzzy dictionary */
    dict: options.dict || undefined,
    /** Suppress progression and success logs. */
    quiet: options.quiet || false,
    /** Output final results as JSON. */
    json: options.json || false,
    /** Whether to bail on the first failure. */
    bail: options.bail || false,
    /** Whether to run regression tests only. */
    regr: options.regr || false,
    /** The path for the visual HTML report. */
    html: options.html || undefined,
    /** The path to the dialer file. */
    dial: options.dial || undefined,
    /** Whether to show the help message. */
    help: options.help || false,
  };

  if (!runConfig.json) {
    radio.on("logMessage", (log) => logger(log));
    radio.on("logFailure", (log) => logger(red(log), "error"));
  }

  if (runConfig.help) {
    radio.emit("logMessage", helpMessage);
    return;
  }

  if (!runConfig.manifestDir) {
    radio.emit(
      "logMessage",
      red(
        "\nNo path to Clarinet project provided. Supply it immediately or face the relentless scrutiny of your contract's vulnerabilities."
      )
    );
    radio.emit("logMessage", helpMessage);
    return;
  }

  if (!runConfig.sutContractName) {
    radio.emit(
      "logMessage",
      red(
        "\nNo target contract name provided. Please provide the contract name to be fuzzed."
      )
    );
    radio.emit("logMessage", helpMessage);
    return;
  }

  if (!runConfig.type || !["test", "invariant"].includes(runConfig.type)) {
    radio.emit(
      "logMessage",
      red(
        "\nInvalid type provided. Please provide the type of test to be executed. Possible values: test, invariant."
      )
    );
    radio.emit("logMessage", helpMessage);
    return;
  }

  // Divider before the run configuration.
  radio.emit("logMessage", LOG_DIVIDER);
  /**
   * The relative path to the manifest file, either `Clarinet.toml` or
   * `Clarinet-<contract-name>.toml`. If the latter exists, it is used.
   */
  const manifestFileName = getManifestFileName(runConfig.manifestDir, runConfig.sutContractName);
  const manifestPath = join(runConfig.manifestDir, manifestFileName);

  if (!existsSync(manifestPath)) {
    radio.emit(
      "logMessage",
      red(`\nError: Could not find ${manifestFileName} in the target directory.`)
    );
    process.exitCode = 1;
    return;
  }
  radio.emit("logMessage", `Using manifest path: ${manifestPath}`);
  radio.emit("logMessage", `Target contract: ${runConfig.sutContractName}`);

  if (options.seed !== undefined) {
    radio.emit("logMessage", `Using seed: ${runConfig.seed}`);
  } else {
    radio.emit("logMessage", `Using random seed: ${runConfig.seed}`);
  }

  if (runConfig.runs !== undefined) {
    radio.emit("logMessage", `Using runs: ${runConfig.runs}`);
  }

  if (runConfig.timeout !== undefined) {
    radio.emit("logMessage", `Using timeout: ${runConfig.timeout}ms`);
  }

  let dictionary: Record<string, any[]> | undefined = undefined;
  if (runConfig.dict) {
    if (existsSync(runConfig.dict as string)) {
      try {
        dictionary = JSON.parse(readFileSync(runConfig.dict as string, "utf8"));
        radio.emit("logMessage", `Using dictionary: ${runConfig.dict}`);
      } catch (e: any) {
        radio.emit("logMessage", red(`\nError parsing dictionary file ${runConfig.dict}: ${e.message}`));
        process.exitCode = 1;
        return;
      }
    } else {
      radio.emit("logMessage", red(`\nError: Dictionary file ${runConfig.dict} not found.`));
      process.exitCode = 1;
      return;
    }
  }

  if (runConfig.quiet) {
    radio.emit("logMessage", `Running in quiet mode.`);
  }

  if (runConfig.bail) {
    radio.emit("logMessage", `Bailing on first failure.`);
  }

  if (runConfig.regr) {
    radio.emit("logMessage", `Running regression tests.`);
  }

  if (runConfig.dial !== undefined) {
    radio.emit("logMessage", `Using dial path: ${runConfig.dial}`);
  }

  if (runConfig.html !== undefined) {
    radio.emit("logMessage", `Using HTML report path: ${runConfig.html}`);
  }

  // Divider between the run configuration and the execution.
  radio.emit("logMessage", LOG_DIVIDER + "\n");

  const { simnet, resetSession, cleanupSession } =
    await issueFirstClassCitizenship(
      runConfig.manifestDir,
      manifestPath,
      runConfig.sutContractName,
      radio
    );

  try {
    /**
     * The list of contract IDs for the SUT contract names, as per the simnet.
     */
    const rendezvousList = Array.from(
      getSimnetDeployerContractsInterfaces(simnet).keys()
    ).filter(
      (deployedContract) =>
        getContractNameFromContractId(deployedContract) ===
        runConfig.sutContractName
    );

    const rendezvousAllFunctions = getFunctionsFromContractInterfaces(
      new Map(
        Array.from(getSimnetDeployerContractsInterfaces(simnet)).filter(
          ([contractId]) => rendezvousList.includes(contractId)
        )
      )
    );

    // Select the testing routine based on `type`.
    // If "invariant", call `checkInvariants` to verify contract invariants.
    // If "test", call `checkProperties` for property-based testing.
    let runResults: any;
    switch (runConfig.type) {
      case "invariant": {
        runResults = await checkInvariants(
          simnet,
          resetSession,
          runConfig.sutContractName,
          rendezvousList,
          rendezvousAllFunctions,
          runConfig.seed,
          runConfig.runs,
          runConfig.timeout,
          dictionary,
          runConfig.dial,
          runConfig.quiet,
          runConfig.json,
          runConfig.bail,
          runConfig.regr,
          radio
        );
        break;
      }

      case "test": {
        runResults = await checkProperties(
          simnet,
          resetSession,
          runConfig.sutContractName,
          rendezvousList,
          rendezvousAllFunctions,
          runConfig.seed,
          runConfig.runs,
          runConfig.timeout,
          dictionary,
          runConfig.quiet,
          runConfig.json,
          runConfig.bail,
          runConfig.regr,
          radio
        );
        break;
      }
    }

    if (runConfig.html && runResults) {
      generateHtmlReport(
        runResults,
        runConfig.sutContractName,
        runConfig.type as any,
        runConfig.html
      );
    }
  } finally {
    cleanupSession();
  }
}

if (require.main === module) {
  main();
}
