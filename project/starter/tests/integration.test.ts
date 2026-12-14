import 'dotenv/config';
import { describe, expect, it } from 'vitest';
import { CodeReviewOrchestrator } from '../src/orchestrator';

const runLiveIntegration = process.env.RUN_LIVE_INTEGRATION === 'true';

describe.skipIf(!runLiveIntegration)('Live PR review integration', () => {
  it('reviews a real GitHub pull request using Claude and configured MCP servers', async () => {
    const hasAnthropicAuth = Boolean(process.env.ANTHROPIC_API_KEY);
    const hasBedrockAuth = Boolean(
      process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
    );

    if (!hasAnthropicAuth && !hasBedrockAuth) {
      throw new Error(
        'Configure ANTHROPIC_API_KEY or AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY.'
      );
    }

    if (!process.env.GITHUB_TOKEN) {
      throw new Error('GITHUB_TOKEN is required for the GitHub MCP server.');
    }

    const orchestrator = new CodeReviewOrchestrator({
      model: process.env.ANTHROPIC_MODEL || 'sonnet'
    });

    const report = await orchestrator.reviewPullRequest(
      'udacity',
      'cd14715-simple-todo-app',
      3
    );

    expect(report.pullRequest).toEqual({
      owner: 'udacity',
      repo: 'cd14715-simple-todo-app',
      number: 3
    });

    expect(report.fileReviews.length).toBeGreaterThan(0);

    for (const fileReview of report.fileReviews) {
      expect(fileReview.file).toBeTruthy();
      expect(fileReview.codeQuality).toBeDefined();
      expect(fileReview.testCoverage).toBeDefined();
      expect(fileReview.refactorings).toBeDefined();
    }

    expect(report.summary.totalFiles).toBe(report.fileReviews.length);
    expect(report.metadata.duration).toBeGreaterThan(0);
  }, 360000);
});
