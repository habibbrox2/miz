# MIZ-UAB Implementation Plan — Phase 1: Foundation

> **Status note (2026-12-26):** This file remains the original Phase 1 implementation plan. Its unchecked items are historical planning records, not a current Phase 2 status. Current repository-wide validation is 243 tests across 29 files (all passing) and `tsc --noEmit` passes. Phase 2 is partially verified; see `PHASE2-ROADMAP.md` for the current acceptance status.

## Overview
Phase 1 establishes the foundational infrastructure for the MIZ Universal Agent Bridge (UAB), requiring 4-6 weeks with the following objectives:

1. Initialize git repository at MIZ root
2. Implement model adapter interfaces (Levels 1, 2, 3)
3. Design and implement tool registry with schema normalization
4. Implement universal action protocol (version 1.0)
5. Extend policy engine for tool-specific evaluation
6. Implement argument validator

## 1. Git Repository Initialization

### 1.1 Commands
```bash
cd /f/development/tools/MIZ

# Initialize git repo (only if not already initialized)
if [ ! -d .git ]; then
  git init
  echo "Git repo initialized"
else
  echo "Git repo already exists"
fi

# Create .gitignore
cat > .gitignore << 'EOF'
node_modules/
runtime/
*.db
.tmp-*
EOF

# Add all existing files and commit
git add .
git commit -m "MIZ-UAB: initial commit - repository baseline for Universal Agent Bridge audit"

# Verify
git log --oneline -1
```

### 1.2 Acceptance Criteria
- [ ] Git repo initialized at `F:\Development\Tools\MIZ` with initial commit
- [ ] `.gitignore` covers node_modules, runtime, and database files
- [ ] All source files tracked in git history
- [ ] Initial commit message follows Conventional Commits format

## 2. Model Adapter Interfaces

### 2.1 Level 1: Native Tool Calling

#### 2.1.1 Interface Definition
```typescript
export interface ModelAdapterLevel1 {
  canNativeToolCalling(): boolean;
  generateToolCall(protocol: UniversalActionProtocol): ToolCallMessage;
  parseToolResult(output: string): ToolResult | null;
  validateArguments(tool: ApprovalClass, args: any): ValidationResult;
  getSupportedTools(): ApprovalClass[];
}
```

#### 2.1.2 Provider Detection
| Provider | Native Tool Calling | Status |
|----------|-------------------|--------|
| OpenCode Desktop | Partial | Works for file/terminal ops within approval flow |
| Codex CLI | Blocked | "Codex tool-call blocked" per provider-compatibility.md |
| Claude Code via CCR | Partial | Works but main model mapping incomplete |

#### 2.1.3 Implementation Tasks
- [ ] Create `src/model-adapters/level1.ts` with interface and base implementation
- [ ] Provider detection logic for OpenCode, Codex, Claude Code
- [ ] Protocol message format normalization (Universal Action Protocol v1.0)
- [ ] Argument schema validation for each tool type
- [ ] Unit tests for each provider's adaptation layer

### 2.2 Level 2: Structured Output

#### 2.2.1 Interface Definition
```typescript
export interface ModelAdapterLevel2 {
  generateJsonPrompt(specification: any): string;
  parseStructuredOutput(output: string, schema: any): any;
  validateOutput(output: any, schema: any): ValidationResult;
  handleCrudOutput(output: any): CRUDResult;
}
```

#### 2.2.2 Implementation Tasks
- [ ] Create `src/model-adapters/level2.ts`
- [ ] JSON-mode prompt engineering patterns
- [ ] Structured output parsing for common patterns (CRUD operations, search results, etc.)
- [ ] Output validation against JSON Schema
- [ ] Edge case handling (malformed JSON, missing fields, type mismatches)

### 2.3 Level 3: Text-Only Model

#### 2.3.1 Interface Definition
```typescript
export interface ModelAdapterLevel3 {
  canTextOnly(): boolean;
  generateTextPrompt(action: string, context: string): string;
  parseTextOnlyOutput(output: string): ParsedAction | null;
  requestClarification(ambiguousPoints: string[]): string;
  generateFallbackPrompt(original: string, error: string): string;
}
```

#### 2.3.2 Implementation Tasks
- [ ] Create `src/model-adapters/level3.ts`
- [ ] Text-only protocol design with `<MIZ_ACTION>...</MIZ_ACTION>` delimiters
- [ ] Action parsing from model text output
- [ ] Clarification request generation
- [ ] Fallback prompt strategies

## 3. Tool Registry with Schema Normalization

### 3.1 Tool Schema Structure
```typescript
interface NormalizedToolSchema {
  tool: string; // canonical name (e.g., "miz.read_file")
  version?: string;
  parameters: {
    type: "object";
    properties: Record<string, NormalizedProperty>;
  };
  required?: string[];
  side_effects: "read" | "write" | "execute" | "network" | "none";
  risk_level: "low" | "medium" | "high";
}

interface NormalizedProperty {
  type: "string" | "number" | "boolean" | "array" | "null";
  description: string;
}
```

### 3.2 Tool Registry Interface
```typescript
interface ToolRegistry {
  register(tool: ApprovalClass, schema: NormalizedToolSchema): void;
  getSchema(tool: ApprovalClass): NormalizedToolSchema | null;
  getAllTools(): { tool: ApprovalClass; schema: NormalizedToolSchema }[];
  normalize(schema: any): NormalizedToolSchema;
  validateArgs(tool: ApprovalClass, args: any): ValidationResult;
}
```

### 3.3 Default Tool Schemas
| Tool | Side Effects | Risk Level | Description |
|------|-------------|-----------|-----------|
| `miz.read_file` | read | low | Read file from task workspace |
| `miz.write_file` | write | medium | Write file to task workspace (requires approval) |
| `miz.terminal_execute` | execute | high | Execute terminal command (requires approval) |
| `miz.terminal_background` | execute | high | Background terminal execution (requires approval) |
| `miz.search_files` | read | low | Search files in workspace |
| `miz.git_status` | none | low | Check git status (read-only) |
| `miz.git_commit` | none | high | Git commit (requires separate approval) |
| `miz.git_push` | none | high | Git push (requires separate approval) |

### 3.3 Implementation Tasks
- [ ] Create `src/tool-registry.ts` with class implementing ToolRegistry interface
- [ ] Register default tool schemas for all ApprovalClass values
- [ ] Provider-specific schema normalization functions
- [ ] Argument validation using normalized schemas
- [ ] Tool discovery for MCP integration

## 4. Universal Action Protocol — Version 1.0

### 4.1 Protocol JSON Structure
```json
{
  "protocol_version": "1.0",
  "action_id": "auto-generated-uuid",
  "type": "tool_call|tool_result|approval_request|approval_decision|task_complete",
  "tool": "registered-tool-name|user_defined",
  "arguments": {
    "param_name": "value"
  } ||
  "output": {
    "result": "success|failure",
    "data": any,
    "error": "error message"
  } ||
  "approval": {
    "decision": "approved|denied|expired|cancelled",
    "nonce": "single-use nonce",
    "reason": "optional reason"
  }
}
```

### 4.2 Protocol Workflow
```
User Request → OpenCode Desktop → Orchestrator → [Planner: Codex] → specification →
[Implementation: OpenCode] → task execution → [Review: Claude] → findings → 
Verification Engine → quality checks → Approval Service → user approval → 
Host-Native Process Runner → execution → Audit Log → metadata recording → Final report to User
```

### 4.3 Protocol Handler Implementation
```typescript
class UniversalActionProtocol {
  static version = "1.0";
  
  static async createToolCall(
    tool: ApprovalClass,
    arguments: any,
    correlationId?: string
  ): Promise<ToolCallMessage>;
  
  static async parseToolResult(
    output: string,
    expectedType: "success" | "failure"
  ): Promise<ToolResult>;
  
  static async createApprovalRequest(
    operation: ApprovalClass,
    target: string,
    arguments: any,
    riskSummary: string
  ): Promise<ApprovalRequest>;
  
  static async parseApprovalDecision(
    output: string
  ): Promise<ApprovalDecisionResult>;
  
  static async createTaskComplete(
    taskId: string,
    status: "passed" | "failed" | "error",
    results: any
  ): Promise<TaskCompleteMessage>;
}
```

### 4.4 Protocol Serialization/Deserialization Tasks
- [ ] Create `src/universal-action-protocol.ts` with class above
- [ ] JSON schema validation for each protocol message type
- [ ] Correlation ID generation and tracking
- [ ] Version compatibility handling (1.0, 1.1, 1.2)
- [ ] Cross-provider protocol message consistency

## 5. Policy Engine Extension — Tool-Specific Evaluation

### 5.1 Current Policy Engine
`evaluate()` method checks: canonical path, traversal segments, ADS, device paths,
executable policy, allowed arguments, allowed working directory,
allowed environment, timeout, max memory, max CPU

Returns: `{decision: "ALLOW"|"DENY", ruleId, reason}`

### 5.2 Tool-Specific Policy Extensions

#### 5.2.1 file.write policy
- contentSha256 validation against candidate content
- expectedTargetState verification (absent/exists/sha256:hex)
- workingDirectory under project allowlist
- riskSummary inclusion in approval

#### 5.2.2 terminal.execute policy
- exact command match against allowed list
- arguments validation (required/forbidden flags)
- workingDirectory under project allowlist
- timeout enforcement (cmdPolicy.timeoutMs)
- maxMemory and maxCPU checks

#### 5.2.3 git.commit policy
- repository root verification
- commit message format validation
- changes under allowed paths only
- no sensitive file modifications

#### 5.2.4 network.egress policy
- destination hostname allowlist
- protocol restrictions (http/https only)
- no credential transmission in plaintext

### 5.3 Policy Engine Enhancement Tasks
- [ ] Extend `evaluate()` method with tool-specific rule branches
- [ ] Add new `PolicyRule` entries for each tool type
- [ ] Update `CommandPolicy` with tool-specific fields
- [ ] Update `AgentPermission` with approval requirements per operation
- [ ] Add policy version tracking and migration
- [ ] Create unit tests for each policy rule

## 6. Argument Validator — Schema-Based Validation

### 6.1 Current State
No dedicated argument validator exists; validation embedded in policy engine.

### 6.2 Validator Interface
```typescript
interface ArgumentValidator {
  validate(tool: ApprovalClass, args: any): ValidationResult;
}

interface ValidationResult {
  valid: boolean;
  errors: Array<{
    field: string;
    reason: string;
  }>;
  riskScore: number; // 0-100
  approved: boolean;
}
```

### 6.3 Validator Implementation
```typescript
class ArgumentValidator implements ArgumentValidator {
  
  constructor(toolRegistry: ToolRegistry, policyEngine: PolicyEngine) {
    this.toolRegistry = toolRegistry;
    this.policyEngine = policyEngine;
  }
  
  async validate(tool: ApprovalClass, args: any): Promise<ValidationResult> {
    // 1. Get normalized schema for tool
    const schema = this.toolRegistry.getSchema(tool);
    if (!schema) return { valid: false, errors: [{field: "tool", reason: "Unknown tool"}], riskScore: 100, approved: false };
    
    // 2. Validate required fields
    const errors: Array<{field: string; reason: string}> = [];
    if (!schema.required) schema.required = [];
    
    for (const req of schema.required) {
      if (!(req in args)) {
        errors.push({field: req, reason: `Required field ${req} missing`});
      }
    }
    
    // 3. Validate property types
    const properties = schema.properties || {};
    for (const [key, prop] of Object.entries(properties)) {
      if (key in args) {
        const value = args[key];
        if (prop.type && typeof value !== prop.type) {
          errors.push({field: `${key}.type`, reason: `Expected ${prop.type}, got ${typeof value}`});
        }
      }
    }
    
    // 4. Risk scoring
    const riskScore = errors.length > 0 ? 80 : 20;
    const approved = errors.length === 0;
    
    return {
      valid: approved,
      errors,
      riskScore,
      approved
    };
  }
}
```

### 6.4 Argument Validator Integration Tasks
- [ ] Create `src/argument-validator.ts` with class above
- [ ] Integrate with ToolRegistry (get normalized schemas)
- [ ] Integrate with PolicyEngine (add risk context)
- [ ] Wire into approval flow (createApproval and consumeApproval)
- [ ] Create comprehensive unit tests for all tool types
- [ ] Integrate with OpenCode Desktop adapter (primary usage)

## 7. Phase 1 Deliverables Summary

| Deliverable | Description | Location |
|-------------|-------------|----------|
| Git repository | Initialized at MIZ root with baseline commit | `F:\Development\Tools\MIZ\.git\` |
| Model adapters | Levels 1, 2, 3 interfaces and base implementations | `src/model-adapters/` |
| Tool registry | Registered tool schemas with normalization | `src/tool-registry.ts` |
| Universal action protocol | v1.0 JSON structure and handler | `src/universal-action-protocol.ts` |
| Policy engine extension | Tool-specific evaluation rules | `src/security/policy-engine.ts` (modified) |
| Argument validator | Schema-based argument validation | `src/argument-validator.ts` |
| Unit tests | Test suite for all new components | `tests/` directory |
| Documentation | Phase 1 implementation guides | `docs/implementation/` |

## 8. Phase 1 Risks and Mitigation

| Risk | Probability | Impact | Mitigation |
|------|-------------|--------|-----------|
| Git repo conflicts | medium | high | Check for existing .git; use `git init` only when absent |
| Model adapter interface redesign | high | medium | Define interfaces carefully upfront; document assumptions |
| Tool registry schema gaps | medium | high | Register all ApprovalClass values; add fallback for unknown tools |
| Protocol version conflicts | low | medium | Use semantic versioning (1.0, 1.1, 1.2); document backward compat |
| Policy engine rule explosion | medium | medium | Group rules by tool type; use inheritance/pattern matching |
| Argument validator edge cases | high | medium | Comprehensive test coverage; include malformed inputs |
| Backward compatibility | medium | high | Maintain existing APIs; add new features as extensions, not replacements |

## 9. Phase 1 Success Metrics

- [ ] Git repository initialized at `F:\Development\Tools\MIZ` with initial commit
- [ ] Model adapter Level 1 interfaces created and provider detection working
- [ ] Model adapter Level 2 JSON-mode prompt generation functional
- [ ] Model adapter Level 3 text-only protocol with `<MIZ_ACTION>` delimiters
- [ ] Tool registry registered with all 9 ApprovalClass schemas
- [ ] Universal action protocol JSON structure validated across providers
- [ ] Policy engine extended with tool-specific evaluation rules for all tool types
- [ ] Argument validator working for all tool types with > 90% test pass rate
- [ ] Unit test suite created with coverage of all new components
- [ ] Documentation for all Phase 1 deliverables completed

---

*Phase 1 implementation plan for MIZ-UAB Architecture Audit findings. Requires 4-6 weeks. 
All existing functionality, architecture, APIs, configurations, and backward compatibility preserved.*