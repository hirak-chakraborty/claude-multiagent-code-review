import { withRetry, withTimeout } from './utils/error-handler';
import { buildSdkEnv } from './utils/sdk-env';
import { query, type AgentDefinition } from '@anthropic-ai/claude-agent-sdk';
import { globalRateLimiter } from './utils/rate-limiter';
import {
  CodeQualityResultSchema,
  TestCoverageResultSchema,
  RefactoringSuggestionSchema
} from './types/analysis-results';
import {
  ReviewReport,
  ReviewReportSchema,
  ReviewReportJSONSchema
} from './types/report-types';
import { mcpServersConfig } from './config/mcp.config';
import {
  codeQualityAnalyzer,
  testCoverageAnalyzer,
  refactoringSuggester
} from './agents';

export interface OrchestratorOptions {
  model?: string;
  maxTurns?: number;
  cwd?: string;
}

const subagents: Record<string, AgentDefinition> = {
  'code-quality-analyzer': codeQualityAnalyzer,
  'test-coverage-analyzer': testCoverageAnalyzer,
  'refactoring-suggester': refactoringSuggester
};

async function* generateMessages(prompt: string) {
  yield {
    type: 'user' as const,
    message: {
      role: 'user' as const,
      content: prompt
    },
    parent_tool_use_id: null,
    session_id: `pr-review-${Date.now()}`
  };
}

export class CodeReviewOrchestrator {
  private readonly model: string;
  private readonly maxTurns: number;
  private readonly cwd: string;

  constructor(options: OrchestratorOptions = {}) {
    this.model = options.model || process.env.ANTHROPIC_MODEL || 'sonnet';
    this.maxTurns = options.maxTurns || 20;
    this.cwd = options.cwd || process.env.PROJECT_ROOT || process.cwd();
  }

  async reviewPullRequest(
    owner: string,
    repo: string,
    prNumber: number
  ): Promise<ReviewReport> {
    if (!owner.trim() || !repo.trim()) {
      throw new Error('Repository owner and name are required.');
    }

    if (!Number.isInteger(prNumber) || prNumber <= 0) {
      throw new Error('Pull request number must be a positive integer.');
    }

    const startTime = Date.now();

    const orchestratorPrompt = `
You are a senior GitHub pull request review orchestrator.

Repository: ${owner}/${repo}
Pull request: #${prNumber}

You coordinate exactly three specialized subagents through the Task tool:

1. code-quality-analyzer:
   Reviews security, performance, maintainability, style, bug risks,
   and best practices.

2. test-coverage-analyzer:
   Identifies existing tests, untested paths, and prioritized test cases.

3. refactoring-suggester:
   Identifies concrete refactoring and design improvement opportunities.

WORKFLOW:

1. Use the configured GitHub MCP tools to retrieve the pull request
   details, changed files, and relevant source information.
2. Identify the changed files and their paths.
3. Delegate code quality analysis to code-quality-analyzer.
4. Delegate test coverage analysis to test-coverage-analyzer.
5. Delegate refactoring analysis to refactoring-suggester.
6. Run the three analyses independently and in parallel where possible.
7. Collect the three results for every reviewed file.
8. Validate that each result follows its corresponding schema.
9. Aggregate all results into one ReviewReport.

IMPORTANT RULES:

- Do not invent files, line numbers, test results, or findings.
- Do not modify repository files.
- Do not skip any of the three specialized agents.
- Use actual evidence from the pull request.
- If a file cannot be analyzed, report the limitation rather than
  inventing a successful analysis.
- Keep recommendations actionable and avoid duplicates.
- The fileReviews array must contain codeQuality, testCoverage,
  and refactorings for each reviewed file.
- Calculate summary values from the collected results.
- Include the pull request owner, repository, and number.
- Include analysis duration and agent version metadata.

Return the complete result using the supplied structured JSON schema.
`;

    
const executeReview = async (): Promise<unknown> => {
  let finalResult: unknown;

  for await (const message of query({
    prompt: generateMessages(orchestratorPrompt),
    options: {
      cwd: this.cwd,
      model: this.model,
      maxTurns: this.maxTurns,
      allowedTools: [
        'Task',
        'mcp__github__get_pull_request',
        'mcp__github__get_pull_request_files',
        'mcp__github__get_file_contents',
      ],
      agents: subagents,
      mcpServers: mcpServersConfig,
      env: buildSdkEnv(),
      outputFormat: {
        type: 'json_schema',
        schema: ReviewReportJSONSchema
      }
    }
  })) {
    if (
      message.type === 'result' &&
      message.subtype === 'success' &&
      message.structured_output
    ) {
      finalResult = message.structured_output;
    } else if (message.type === 'result' && message.subtype !== 'success') {
      throw new Error(`PR review failed: ${message.subtype}`);
    }
  }

  if (!finalResult) {
    throw new Error('The orchestrator did not produce a structured report.');
  }

  return finalResult;
};

const finalResult = await globalRateLimiter.acquire(10000)
  .then(async () => {
    try {
      return await withRetry(
        () =>
          withTimeout(
            executeReview,
            300000,
            'Pull request review timed out'
          ),
        {
          maxRetries: 2,
          baseDelay: 1000
        }
      );
    } finally {
      globalRateLimiter.release();
    }
  });


    const parsed = ReviewReportSchema.parse(finalResult);

    const report: ReviewReport = {
      ...parsed,
      metadata: {
        ...parsed.metadata,
        analyzedAt: new Date().toISOString(),
        duration: Date.now() - startTime
      }
    };

    // Validate the final report after adding runtime metadata.
    return ReviewReportSchema.parse(report);
  }
}
