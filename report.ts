import { writeFileSync, mkdirSync } from "fs";
import { dirname, resolve } from "path";
import { Statistics, RunDetails, InvariantCounterExample, TestCounterExample } from "./heatstroke.types";
import { getContractNameFromContractId } from "./shared";

export const generateHtmlReport = (
    runResults: { runDetails: any; statistics: Statistics },
    targetContractName: string,
    type: "invariant" | "test",
    outputPath: string
) => {
    const { runDetails, statistics } = runResults;
    const { seed, numRuns, failed, error, counterexample } = runDetails;

    const html = `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Rendezvous Fuzzing Report - ${targetContractName}</title>
    <style>
        :root {
            --bg: #0f172a;
            --card-bg: #1e293b;
            --text: #f1f5f9;
            --text-dim: #94a3b8;
            --primary: #38bdf8;
            --success: #22c55e;
            --failure: #ef4444;
            --warning: #f59e0b;
            --border: #334155;
        }

        body {
            font-family: 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            background-color: var(--bg);
            color: var(--text);
            line-height: 1.5;
            margin: 0;
            padding: 2rem;
        }

        .container {
            max-width: 1000px;
            margin: 0 auto;
        }

        header {
            margin-bottom: 2rem;
            border-bottom: 2px solid var(--border);
            padding-bottom: 1rem;
            display: flex;
            justify-content: space-between;
            align-items: flex-end;
        }

        h1 { margin: 0; font-size: 2rem; color: var(--primary); }
        .meta { color: var(--text-dim); font-size: 0.9rem; }

        .summary-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
            gap: 1.5rem;
            margin-bottom: 2rem;
        }

        .card {
            background-color: var(--card-bg);
            border: 1px solid var(--border);
            border-radius: 0.75rem;
            padding: 1.5rem;
            box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);
        }

        .stat-label { font-size: 0.875rem; color: var(--text-dim); margin-bottom: 0.5rem; }
        .stat-value { font-size: 1.5rem; font-weight: 700; }
        .success { color: var(--success); }
        .failure { color: var(--failure); }

        .section-title {
            font-size: 1.25rem;
            margin: 2rem 0 1rem;
            display: flex;
            align-items: center;
            gap: 0.5rem;
        }

        .counterexample {
            background-color: #000;
            padding: 1.5rem;
            border-radius: 0.75rem;
            border-left: 4px solid var(--failure);
            margin-bottom: 2rem;
            overflow-x: auto;
        }

        pre {
            margin: 0;
            font-family: 'Fira Code', 'Courier New', Courier, monospace;
            font-size: 0.9rem;
            color: #e2e8f0;
        }

        table {
            width: 100%;
            border-collapse: collapse;
            background-color: var(--card-bg);
            border-radius: 0.75rem;
            overflow: hidden;
            border: 1px solid var(--border);
        }

        th, td {
            text-align: left;
            padding: 1rem;
            border-bottom: 1px solid var(--border);
        }

        th {
            background-color: #1a2233;
            color: var(--text-dim);
            font-weight: 600;
            text-transform: uppercase;
            font-size: 0.75rem;
            letter-spacing: 0.05em;
        }

        .badge {
            padding: 0.25rem 0.5rem;
            border-radius: 9999px;
            font-size: 0.75rem;
            font-weight: 600;
        }
        .badge-success { background-color: rgba(34, 197, 94, 0.2); color: var(--success); }
        .badge-failure { background-color: rgba(239, 68, 68, 0.2); color: var(--failure); }
        .badge-warning { background-color: rgba(245, 158, 11, 0.2); color: var(--warning); }

        .footer {
            margin-top: 4rem;
            text-align: center;
            color: var(--text-dim);
            font-size: 0.875rem;
        }
    </style>
</head>
<body>
    <div class="container">
        <header>
            <div>
                <h1>Rendezvous Report</h1>
                <div class="meta">${targetContractName} &bull; ${new Date().toLocaleString()}</div>
            </div>
            <div class="meta">Seed: ${seed}</div>
        </header>

        <div class="summary-grid">
            <div class="card">
                <div class="stat-label">Result</div>
                <div class="stat-value ${failed ? 'failure' : 'success'}">${failed ? 'FAILED' : 'PASSED'}</div>
            </div>
            <div class="card">
                <div class="stat-label">Total Runs</div>
                <div class="stat-value">${numRuns}</div>
            </div>
            <div class="card">
                <div class="stat-label">Test Type</div>
                <div class="stat-value" style="text-transform: capitalize;">${type}</div>
            </div>
        </div>

        ${failed ? `
        <h2 class="section-title">Critical Failure Found</h2>
        <div class="counterexample">
            <pre><strong>Error:</strong> ${error?.message || "Contract invariant violated"}
<br><strong>Counterexample:</strong>
${formatCounterExample(counterexample[0], type)}
            </pre>
        </div>
        ` : ''}

        <h2 class="section-title">Execution Statistics</h2>
        <table>
            <thead>
                <tr>
                    <th>Function Name</th>
                    <th>Successful</th>
                    <th>Failed/Ignored</th>
                    ${type === 'test' ? '<th>Discarded</th>' : ''}
                    <th>Status</th>
                </tr>
            </thead>
            <tbody>
                ${renderStatistics(statistics, type)}
            </tbody>
        </table>

        <div class="footer">
            Generated by Rendezvous &bull; The Clarity Fuzzer
        </div>
    </div>
</body>
</html>
  `;

    const absolutePath = resolve(outputPath);
    mkdirSync(dirname(absolutePath), { recursive: true });
    writeFileSync(absolutePath, html, "utf-8");
};

function formatCounterExample(ce: any, type: "invariant" | "test"): string {
    if (type === "invariant") {
        const ice = ce as InvariantCounterExample;
        return JSON.stringify({
            contract: getContractNameFromContractId(ice.rendezvousContractId),
            selectedFunctions: ice.selectedFunctions.map(f => f.name),
            args: ice.selectedFunctionsArgsList,
            invariant: ice.selectedInvariant.name,
            invariantArgs: ice.invariantArgs
        }, null, 2);
    } else {
        const tce = ce as TestCounterExample;
        return JSON.stringify({
            contract: getContractNameFromContractId(tce.rendezvousContractId),
            testFunction: tce.selectedTestFunction.name,
            args: tce.functionArgs
        }, null, 2);
    }
}

function renderStatistics(stats: Statistics, type: "invariant" | "test"): string {
    let rows = "";
    if (type === "invariant") {
        const sut = stats.sut!;
        const inv = stats.invariant!;

        // Add SUT functions
        for (const [name, count] of sut.successful) {
            const failedCount = sut.failed.get(name) || 0;
            rows += `
                <tr>
                    <td><code>${name}</code></td>
                    <td>${count}</td>
                    <td>${failedCount}</td>
                    <td><span class="badge badge-success">SUT</span></td>
                </tr>
            `;
        }

        // Add Invariants
        for (const [name, count] of inv.successful) {
            const failedCount = inv.failed.get(name) || 0;
            rows += `
                <tr>
                    <td><code>${name}</code></td>
                    <td>${count}</td>
                    <td>${failedCount}</td>
                    <td><span class="badge ${failedCount > 0 ? 'badge-failure' : 'badge-success'}">INVARIANT</span></td>
                </tr>
            `;
        }
    } else {
        const tests = stats.test!;
        for (const [name, count] of tests.successful) {
            const failedCount = tests.failed.get(name) || 0;
            const discardedCount = tests.discarded.get(name) || 0;
            rows += `
                <tr>
                    <td><code>${name}</code></td>
                    <td>${count}</td>
                    <td>${failedCount}</td>
                    <td>${discardedCount}</td>
                    <td><span class="badge ${failedCount > 0 ? 'badge-failure' : 'badge-success'}">PROPERTY</span></td>
                </tr>
            `;
        }
    }
    return rows;
}
