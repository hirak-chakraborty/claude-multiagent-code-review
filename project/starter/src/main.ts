
import 'dotenv/config';
import { CodeReviewOrchestrator } from './orchestrator';
import { ReportGenerator } from './utils/report-generator';
import { mkdir, writeFile } from 'node:fs/promises';

async function main() {
  const [owner, repo, prStr] = process.argv.slice(2);

  // Validate command-line arguments
  if (!owner || !repo || !prStr) {
    console.error('Usage: npm run dev -- <owner> <repo> <pr-number>');
    process.exitCode = 1;
    return;
  }

  const prNumber = Number(prStr);
  if (!Number.isInteger(prNumber) || prNumber <= 0) {
    console.error('Error: PR number must be a positive integer.');
    process.exitCode = 1;
    return;
  }

  // Validate authentication
  const hasAnthropicAuth = Boolean(process.env.ANTHROPIC_API_KEY);
  const hasBedrockAuth = Boolean(
    process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
  );

  if (!hasAnthropicAuth && !hasBedrockAuth) {
    console.error(
      'Authentication missing. Configure ANTHROPIC_API_KEY or AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY.'
    );
    process.exitCode = 1;
    return;
  }
  // Validate GitHub token
  if (!process.env.GITHUB_TOKEN) {
    console.error('Error: GITHUB_TOKEN is required.');
    process.exitCode = 1;
    return;
  }
  // Validate model configuration
  const model = process.env.ANTHROPIC_MODEL;
  if (!model) {
    console.error('Error: ANTHROPIC_MODEL is not configured.');
    process.exitCode = 1;
    return;
  }

  console.log(`Starting review: ${owner}/${repo} PR #${prNumber}`);

  try {
    const orchestrator = new CodeReviewOrchestrator({ model });
    const report = await orchestrator.reviewPullRequest(owner, repo, prNumber);

    const generator = new ReportGenerator();
    const outputDir = 'reports';

    await mkdir(outputDir, { recursive: true });

    await Promise.all([
      writeFile(`${outputDir}/pr-${prNumber}.md`, generator.generateMarkdownReport(report)),
      writeFile(`${outputDir}/pr-${prNumber}.html`, generator.generateHTMLReport(report)),
      writeFile(`${outputDir}/pr-${prNumber}.json`, generator.generateJSONReport(report))
    ]);

    console.log(`Review completed. Reports saved in ${outputDir}/`);
  } catch (error) {
    console.error('Review failed:', error);
    process.exitCode = 1;
  }
}

main();
