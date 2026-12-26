# MIZ-UAB Phase 2: Core Infrastructure — Roadmap

## Current status — 2026-12-26

**Phase 2: PARTIALLY VERIFIED (not formally complete).** Source implementations exist for Level 2/3 adapters, broker approval, MCP integration and argument-validator caching/batch validation. Level 2 (5 tests) and Level 3 (4 tests) targeted suites pass; MCP integration is exercised in the repository suite. Full UAP deployment across every provider adapter and a complete Phase 2 acceptance sign-off remain unverified.

Current whole-repository validation: **29 test files / 243 tests passed**, plus TypeScript `tsc --noEmit` passed. The 243 count is not a Phase 2-only test count. The previous `tests/test-level2-adapter.ts` and `tests/test-level3-adapter.ts` references were incorrect; actual paths are `tests/level2-adapter.test.ts` and `tests/level3-adapter.test.ts`.
## Overview
Phase 2 extends the MIZ-UAB Phase 1 foundations with core infrastructure improvements, model adapter Levels 2 & 3 full implementation, tool registry MCP integration, universal action protocol deployment, and policy engine broker integration.

## Timeline Estimate
- **Duration**: 3-4 weeks
- **Depends on**: Phase 1 completion (all deliverables verified)
- **Risk**: Low — builds on verified Phase 1 foundations

## Implementation Streams

### Stream 1: Model Adapter Levels 2 & 3

#### 2.1 Level 2: Structured Output (JSON Mode)
**Objective**: Enable JSON-mode communication with models that support structured output.

**Key Features**:
- `generateJsonPrompt(specification)` — Generate prompts optimized for JSON-mode model responses
- `parseStructuredOutput(output, schema)` — Parse model output against JSON Schema, with fallbacks
- `validateOutput(output, schema)` — Validate parsed output against expected schema
- `handleCrUDOutput(output)` — Handle CRUD operation results with consistent structure

**Schema Patterns Supported**:
- Create operations: `{success: boolean, data: T, error?: string}`
- Read operations: `{success: boolean, data: T | null, error?: string}`
- Update operations: `{success: boolean, data: T, changed: boolean, error?: string}`
- Delete operations: `{success: boolean, data: T | null, error?: string}`

**Files**:
- `src/model-adapters/level2.ts` — Full Level 2 implementation
- `tests/level2-adapter.test.ts` — 5 unit tests

#### 2.2 Level 3: Text-Only Model
**Objective**: Enable text-only model communication with `<MIZ_ACTION>...</MIZ_ACTION>` delimiters.

**Key Features**:
- `canTextOnly()` — Detect if model supports only text output
- `generateTextPrompt(action, context)` — Generate text prompts with action descriptions
- `parseTextOnlyOutput(output)` — Parse `<MIZ_ACTION>...</MIZ_ACTION>` delimiters from model text
- `requestClarification(ambiguousPoints)` — Generate clarification requests
- `generateFallbackPrompt(original, error)` — Generate fallback prompts on parse failure

**Action Delimiter Format**:
```
<MIZ_ACTION>
{
  "tool": "file.write",
  "arguments": {
    "target": "C:/path/to/file",
    "candidateContent": "file content",
    "purpose": "operation purpose",
    "riskSummary": "risk description"
  }
}
</MIZ_ACTION>
```

**Files**:
- `src/model-adapters/level3.ts` — Full Level 3 implementation
- `tests/level3-adapter.test.ts` — 4 unit tests

### Stream 2: Tool Registry MCP Integration

**Objective**: Integrate ToolRegistry with MCP adapters for filesystem, terminal, and browser operations.

**Key Features**:
- `registerMCPHandler(tool, mcpHandler)` — Register MCP-specific handler for a tool
- `getMCPHandler(tool)` — Get registered MCP handler
- `invokeMCP(tool, operation, args)` — Invoke tool through MCP adapter
- `discoverMCPTools()` — Discover available MCP tools
- Schema normalization for MCP-specific parameter formats

**MCP Integration Points**:
- Filesystem: `miz.read_file`, `miz.write_file`, `miz.search_files`
- Terminal: `miz.terminal_execute`, `miz.terminal_background`
- Browser: (future) web navigation, element interaction

**Files**:
- `src/tool-registry.ts` — Add MCP integration methods
- `src/mcp/integrations/` — MCP adapter integrations

### Stream 3: Universal Action Protocol Deployment

**Objective**: Deploy protocol v1.0 across all model provider adapters with monitoring and audit logging.

**Key Features**:
- Protocol version compatibility handling
- Correlation ID tracking across distributed systems
- Audit log generation for all protocol messages
- Message format validation across providers
- Version migration utilities (1.0 → 1.1 → 1.2)

**Deployment Features**:
- `ProtocolMonitor` — Monitor protocol message flows
- `VersionAdapter` — Adapt between protocol versions
- `AuditLogger` — Log all protocol messages for audit

**Files**:
- `src/universal-action-protocol.ts` — Add deployment and monitoring
- `src/protocol/Monitor.ts` — New protocol monitoring module
- `src/protocol/VersionAdapter.ts` — New version adaptation module

### Stream 4: Policy Engine Broker Integration

**Objective**: Integrate PolicyEngineExtended with MIZ brokers for approval workflow hooks.

**Key Features**:
- `broker.evaluated(evaluation)` — Report policy evaluation to broker
- `broker.approvalRequested(request)` — Handle approval requests from broker
- `broker.approvalDecision(decision)` — Handle user approval decisions
- Policy version tracking and migration
- Gateway policy evaluation for cross-project operations

**Broker Integration Points**:
- File write approval: contentSha256, expectedTargetState
- Terminal execution approval: command, workingDirectory, timeout
- Git operations: repository root, changes under allowed paths
- Network egress: hostname protocol, port restrictions

**Files**:
- `src/security/policy-engine.ts` — Add broker integration
- `src/security/broker-approval.ts` — New broker approval module (250-300 lines)
- `tests/test-policy-broker.ts` — 10+ unit tests

### Stream 5: Argument Validator Production Enhancements

**Objective**: Add production-grade features to ArgumentValidator.

**Key Features**:
- Validation caching for repeated schema checks (LRU cache, TTL)
- Batch validation for bulk argument validation
- Validation middleware for OpenCode Desktop integration
- Error aggregation and reporting
- Performance metrics tracking

**Production Features**:
- `ValidatorCache` — LRU cache for schema lookups
- `batchValidate(tools, argsArray)` — Validate multiple argument sets
- `ValidationMiddleware` — Express/Connect-style middleware
- `validationMetrics` — Track validation performance

**Files**:
- `src/argument-validator.ts` — Production enhancements
- `src/middleware/validation-middleware.ts` — New middleware module
- `tests/test-argument-validator-prod.ts` — 10+ production tests

## Acceptance Criteria Summary

| # | Criterion | Status |
|---|-----------|--------|
| 1 | Model Adapter Level 2: JSON-mode prompt generation functional | Implemented; 5 targeted tests pass |
| 2 | Model Adapter Level 3: Text-only protocol with `<MIZ_ACTION>` delimiters | Implemented; 4 targeted tests pass |
| 3 | Tool Registry: MCP integration with schema normalization | Source present; repository MCP integration tests pass; dedicated Phase 2 sign-off pending |
| 4 | Universal Action Protocol: Deployed across all provider adapters | Partially evidenced; universal provider-wide deployment not verified |
| 5 | Policy Engine: Broker integration with approval workflow hooks | Broker approval source present; full acceptance mapping pending |
| 6 | Argument Validator: Production enhancements with caching/middleware | Caching and batch validation implemented; complete middleware acceptance not verified |
| 7 | Current repository test suite | 243/243 passed across 29 files (2026-12-26); not Phase 2-only |
| 8 | Documentation for Phase 2 deliverables completed | Documentation corrected; Phase 2 acceptance sign-off remains pending |

## Constraints Preserved

- ✅ No source/config/git/dependency changes without explicit user permission
- ✅ Approval policy: "Never ask the user for approval"
- ✅ Zinjira branding: "MIZ Plugin/Agent" also accepts "Zinjira"
- ✅ Report language: Bengali with technical English terms
- ✅ Host-native execution: NOT a security boundary
- ✅ Default deny policy: Every operation must be explicitly allowed
- ✅ Git read-only: Status and diff only
- ✅ No secrets in logs

## Phase 2 Dependencies

- ✅ Phase 1 complete (Phase 1 foundation exists; historical 48-test count is obsolete)
- ✅ Model Adapter Level 1 interface (phase 1 deliverable)
- ✅ Tool Registry with 9 ApprovalClass schemas (phase 1 deliverable)
- ✅ Universal Action Protocol v1.0 (phase 1 deliverable)
- ✅ Policy Engine Extended with tool-specific rules (phase 1 deliverable)
- ✅ Argument Validator with schema-based validation (phase 1 deliverable)

## Success Metrics (Phase 2)

- [ ] Model Adapter Level 2: JSON-mode prompt generation functional
- [ ] Model Adapter Level 3: Text-only protocol with `<MIZ_ACTION>` delimiters
- [ ] Tool Registry: MCP integration with schema normalization
- [ ] Universal Action Protocol: Deployed across all provider adapters
- [ ] Policy Engine: Broker integration with approval workflow hooks
- [ ] Argument Validator: Production enhancements with caching/middleware
- [ ] Current repository-wide tests pass (243 tests; see dated validation result)
- [ ] Documentation for Phase 2 deliverables completed
- [ ] Constraint preservation audit (not yet re-verified)

---
*Phase 2 roadmap for MIZ-UAB Architecture Audit. Status reflects repository evidence as of 2026-12-26; Phase 2 is not formally signed off complete.*