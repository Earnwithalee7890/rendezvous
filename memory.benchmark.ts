import { execSync } from "child_process";
import fs from "fs";
import path from "path";

// A script to measure heap usage during execution:
const testScript = `
  const { EventEmitter } = require("events");
  const { checkInvariants } = require("./dist/invariant");
  const { issueFirstClassCitizenship } = require("./dist/citizen");
  const { getFunctionsFromContractInterfaces, getSimnetDeployerContractsInterfaces } = require("./dist/shared");
  
  async function runMemoryTest() {
    const radio = new EventEmitter();
    const { simnet, resetSession, cleanupSession } = await issueFirstClassCitizenship(
      "example",
      "example/Clarinet.toml",
      "counter",
      radio
    );

    const rendezvousList = Array.from(
      getSimnetDeployerContractsInterfaces(simnet).keys()
    ).filter(deployedContract => deployedContract.endsWith(".counter"));

    const rendezvousAllFunctions = getFunctionsFromContractInterfaces(
      new Map(
        Array.from(getSimnetDeployerContractsInterfaces(simnet)).filter(
          ([contractId]) => rendezvousList.includes(contractId)
        )
      )
    );

    let initialMemory = process.memoryUsage().heapUsed;

    try {
      // Check invariants for 1000 runs
      await checkInvariants(
        simnet,
        resetSession,
        "counter",
        rendezvousList,
        rendezvousAllFunctions,
        12345, // static seed
        1000,  // long runs
        undefined, // no timeout
        undefined, // no dict
        undefined, // dial
        true, // quiet
        true, // json
        true, // bail
        false, // regr
        radio
      );
      
      let finalMemory = process.memoryUsage().heapUsed;
      let diffMB = (finalMemory - initialMemory) / 1024 / 1024;
      
      if (diffMB > 250) {
        console.error("Memory increased heavily: " + diffMB + " MB");
        process.exit(1);
      } else {
        console.log("Memory stable. Increase:", diffMB, "MB");
        process.exit(0);
      }

    } finally {
      cleanupSession();
    }
  }

  runMemoryTest().catch(e => {
    console.error(e);
    process.exit(1);
  });
`;

const tmpFilePath = path.join(__dirname, "temp-memory-test.js");
fs.writeFileSync(tmpFilePath, testScript);

try {
  const output = execSync("node temp-memory-test.js", {
    encoding: "utf-8",
    timeout: 120000,
    maxBuffer: 1024 * 1024 * 50,
  });
  if (!output.includes("Memory stable")) {
    console.error("Memory test output did not contain expected text:", output);
    process.exit(1);
  } else {
    console.log("Memory leak test passed successfully.");
  }
} finally {
  if (fs.existsSync(tmpFilePath)) {
    fs.unlinkSync(tmpFilePath);
  }
}
