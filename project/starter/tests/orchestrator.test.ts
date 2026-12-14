
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockQuery, mockAcquire, mockRelease } = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  mockAcquire: vi.fn(),
  mockRelease: vi.fn()
}));

vi.mock('@anthropic-ai/claude-agent-sdk', () => ({
  query: mockQuery
}));

vi.mock('../src/utils/rate-limiter', () => ({
  globalRateLimiter: {
    acquire: mockAcquire,
    release: mockRelease
  }
}));

import { CodeReviewOrchestrator } from '../src/orchestrator';

function createMockReport() {
  return {
    pullRequest: {
      owner: 'test-owner',
      repo: 'test-repo',
      number: 1
    },
    fileReviews: [
      {
        file: 'src/example.ts',
        codeQuality: {
          file: 'src/example.ts',
          issues: [],
          overallScore: 90,
          summary: 'No major quality issues found.'
        },
        testCoverage: {
          file: 'src/example.ts',
          hasTests: true,
          testFiles: ['tests/example.test.ts'],
          untestedPaths: [],
          coverageEstimate: 90,
          summary: 'Good test coverage.'
        },
        refactorings: {
          file: 'src/example.ts',
          suggestions: [],
          summary: 'No significant refactoring required.'
        }
      }
    ],
    summary: {
      totalFiles: 1,
      overallScore: 90,
      criticalIssues: 0,
      highPriorityTests: 0,
      refactoringOpportunities: 0
    },
    recommendations: [],
    metadata: {
      analyzedAt: '2026-12-14T00:00:00.000Z',
      duration: 1000,
      agentVersions: {
        'code-quality-analyzer': 'test',
        'test-coverage-analyzer': 'test',
        'refactoring-suggester': 'test'
      }
    }
  };
}

async function* successfulResponse(report = createMockReport()) {
  yield {
    type: 'result',
    subtype: 'success',
    structured_output: report
  };
}

async function* unsuccessfulResponse() {
  yield {
    type: 'result',
    subtype: 'error_during_execution'
  };
}

async function* missingOutputResponse() {
  yield {
    type: 'result',
    subtype: 'success'
  };
}

describe('CodeReviewOrchestrator', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockAcquire.mockResolvedValue(undefined);

    // Return a fresh async generator for every SDK invocation.
    mockQuery.mockImplementation(() => successfulResponse());
  });

  describe('Configuration', () => {
    it('should initialize with default options', () => {
      const orchestrator = new CodeReviewOrchestrator();

      expect(orchestrator).toBeInstanceOf(CodeReviewOrchestrator);
    });

    it('should accept custom configuration', () => {
      const orchestrator = new CodeReviewOrchestrator({
        model: 'sonnet',
        maxTurns: 10,
        cwd: '.'
      });

      expect(orchestrator).toBeInstanceOf(CodeReviewOrchestrator);
    });
  });

  describe('Input validation', () => {
    it('should reject an empty repository owner', async () => {
      const orchestrator = new CodeReviewOrchestrator();

      await expect(
        orchestrator.reviewPullRequest('', 'test-repo', 1)
      ).rejects.toThrow('Repository owner and name are required.');

      expect(mockQuery).not.toHaveBeenCalled();
    });

    it('should reject an empty repository name', async () => {
      const orchestrator = new CodeReviewOrchestrator();

      await expect(
        orchestrator.reviewPullRequest('owner', '', 1)
      ).rejects.toThrow('Repository owner and name are required.');

      expect(mockQuery).not.toHaveBeenCalled();
    });

    it('should reject an invalid PR number', async () => {
      const orchestrator = new CodeReviewOrchestrator();

      await expect(
        orchestrator.reviewPullRequest('owner', 'repo', 0)
      ).rejects.toThrow('Pull request number must be a positive integer.');

      expect(mockQuery).not.toHaveBeenCalled();
    });
  });

  describe('Agent configuration and delegation', () => {
    it('should configure all three specialized agents', async () => {
      const orchestrator = new CodeReviewOrchestrator();

      await orchestrator.reviewPullRequest('owner', 'repo', 1);

      const options = mockQuery.mock.calls[0][0].options;

      expect(options.agents).toHaveProperty('code-quality-analyzer');
      expect(options.agents).toHaveProperty('test-coverage-analyzer');
      expect(options.agents).toHaveProperty('refactoring-suggester');

      expect(Object.keys(options.agents)).toHaveLength(3);
    });

    it('should enable Task delegation', async () => {
      const orchestrator = new CodeReviewOrchestrator();

      await orchestrator.reviewPullRequest('owner', 'repo', 1);

      const options = mockQuery.mock.calls[0][0].options;

      expect(options.allowedTools).toContain('Task');
    });

    it('should configure structured JSON output', async () => {
      const orchestrator = new CodeReviewOrchestrator();

      await orchestrator.reviewPullRequest('owner', 'repo', 1);

      const options = mockQuery.mock.calls[0][0].options;

      expect(options.outputFormat.type).toBe('json_schema');
      expect(options.outputFormat.schema).toBeDefined();
    });

    it('should configure GitHub and ESLint MCP servers', async () => {
      const orchestrator = new CodeReviewOrchestrator();

      await orchestrator.reviewPullRequest('owner', 'repo', 1);

      const options = mockQuery.mock.calls[0][0].options;

      expect(options.mcpServers).toHaveProperty('github');
      expect(options.mcpServers).toHaveProperty('eslint');
    });
  });

  describe('Rate limiter integration', () => {
    it('should acquire and release the rate limiter after a successful review', async () => {
      const orchestrator = new CodeReviewOrchestrator();

      await orchestrator.reviewPullRequest('owner', 'repo', 1);

      expect(mockAcquire).toHaveBeenCalledWith(10000);
      expect(mockRelease).toHaveBeenCalledTimes(1);
    });

    it('should release the rate limiter when review output is invalid', async () => {
      mockQuery.mockImplementation(() => (async function* () {
        yield {
          type: 'result',
          subtype: 'success',
          structured_output: { invalid: true }
        };
      })());

      const orchestrator = new CodeReviewOrchestrator();

      await expect(
        orchestrator.reviewPullRequest('owner', 'repo', 1)
      ).rejects.toThrow();

      expect(mockAcquire).toHaveBeenCalledWith(10000);
      expect(mockRelease).toHaveBeenCalledTimes(1);
    });
  });

  describe('Report generation and validation', () => {
    it('should aggregate the structured report', async () => {
      const orchestrator = new CodeReviewOrchestrator();

      const report = await orchestrator.reviewPullRequest(
        'test-owner',
        'test-repo',
        1
      );

      expect(report.pullRequest.owner).toBe('test-owner');
      expect(report.pullRequest.repo).toBe('test-repo');
      expect(report.pullRequest.number).toBe(1);

      expect(report.fileReviews).toHaveLength(1);
      expect(report.fileReviews[0].file).toBe('src/example.ts');

      expect(report.summary.overallScore).toBe(90);
      expect(report.metadata.duration).toBeGreaterThanOrEqual(0);
      expect(report.metadata.analyzedAt).toBeDefined();
    });

    it('should reject missing structured output after retries', async () => {
      mockQuery.mockImplementation(() => missingOutputResponse());

      const orchestrator = new CodeReviewOrchestrator();

      await expect(
        orchestrator.reviewPullRequest('owner', 'repo', 1)
      ).rejects.toThrow('Operation failed after 3 attempts');

      expect(mockQuery).toHaveBeenCalledTimes(3);
    });

    it('should reject unsuccessful SDK results after retries', async () => {
      mockQuery.mockImplementation(() => unsuccessfulResponse());

      const orchestrator = new CodeReviewOrchestrator();

      await expect(
        orchestrator.reviewPullRequest('owner', 'repo', 1)
      ).rejects.toThrow('Operation failed after 3 attempts');

      expect(mockQuery).toHaveBeenCalledTimes(3);
    });

    it('should reject invalid structured output', async () => {
      mockQuery.mockImplementation(() => (async function* () {
        yield {
          type: 'result',
          subtype: 'success',
          structured_output: {
            invalid: true
          }
        };
      })());

      const orchestrator = new CodeReviewOrchestrator();

      await expect(
        orchestrator.reviewPullRequest('owner', 'repo', 1)
      ).rejects.toThrow();

      expect(mockQuery).toHaveBeenCalledTimes(1);
    });
  });

  describe('Complete orchestration workflow', () => {
    it('should complete a PR review with all agents, MCP servers and structured output', async () => {
      const orchestrator = new CodeReviewOrchestrator();

      const mockReport = createMockReport();
      mockReport.pullRequest.owner = 'udacity';
      mockReport.pullRequest.repo = 'cd14715-simple-todo-app';
      mockReport.pullRequest.number = 3;

      mockQuery.mockImplementation(() => successfulResponse(mockReport));

      const report = await orchestrator.reviewPullRequest(
        'udacity',
        'cd14715-simple-todo-app',
        3
      );

      expect(mockQuery).toHaveBeenCalledTimes(1);

      const request = mockQuery.mock.calls[0][0];
      const options = request.options;

      expect(options.agents).toHaveProperty('code-quality-analyzer');
      expect(options.agents).toHaveProperty('test-coverage-analyzer');
      expect(options.agents).toHaveProperty('refactoring-suggester');

      expect(options.allowedTools).toContain('Task');

      expect(options.mcpServers).toHaveProperty('github');
      expect(options.mcpServers).toHaveProperty('eslint');

      expect(options.outputFormat.type).toBe('json_schema');

      expect(report.pullRequest).toEqual({
        owner: 'udacity',
        repo: 'cd14715-simple-todo-app',
        number: 3
      });

      expect(report.fileReviews.length).toBeGreaterThan(0);
      expect(report.summary.overallScore).toBe(90);
      expect(report.metadata.duration).toBeGreaterThanOrEqual(0);
    });
  });
});
