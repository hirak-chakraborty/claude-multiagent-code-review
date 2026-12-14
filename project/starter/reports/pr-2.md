# 🔍 Code Review Report

## Summary

| Metric | Value |
|--------|-------|
| **Overall Score** | 20/100 |
| **Files Reviewed** | 1 |
| **Critical Issues** | 3 |
| **High Priority Tests** | 7 |
| **Refactoring Opportunities** | 6 |

## 🎯 Top Recommendations

1. 🚨 **security**: Do not merge. Convert searchTodos, searchTodosByStatus and getTodosByUser to parameterized queries ($1 with a params array), matching getTodoById, updateTodoStatus and deleteTodo. Remove the vulnerability comments.
   - Files: src/todo.ts

2. ⚠️ **bug-risk**: Change searchTodosByStatus to accept boolean (matching Todo.completed), or parse and validate 'true'/'false' at the boundary and reject other values.
   - Files: src/todo.ts

3. ⚠️ **testing**: Add tests for all three search functions. Include injection-regression tests (payload in params, not SQL text), with db.query mocked since MockDatabase always returns []. Also cover empty keyword, wildcard characters, and empty results.
   - Files: src/todo.test.ts, src/todo.ts

4. 📝 **bug-risk**: Validate search inputs: trim and handle an empty keyword explicitly, enforce a maximum keyword length, and escape LIKE wildcards with an ESCAPE clause (check the SQL dialect first).
   - Files: src/todo.ts

5. 📝 **best-practice**: Correct the misleading 'Clean, secure implementation' header claim and remove the vulnerability comments once the code is fixed.
   - Files: src/todo.ts

## 📁 File Details

### 📄 `src/todo.ts`

**Quality Score:** 22/100 | **Coverage:** ~18%

#### Issues (8)
  - Line 121: `critical` searchTodos interpolates the raw keyword into SQL via a template literal (title and description LIKE '%${keyword}%') and calls db.query with no params. A keyword containing a single quote can alter the query.
  - Line 132: `critical` searchTodosByStatus concatenates the unvalidated string parameter into SQL: 'SELECT * FROM todos WHERE completed = ' + completed. Inputs such as '1 OR 1=1' change query semantics.
  - Line 143: `critical` getTodosByUser interpolates userId inside quotes in a template literal with no params, enabling injection and cross-user data exposure.

  *...and 5 more*

#### Test Gaps (11)
  - `searchTodos(keyword: string) (src/todo.ts ~L119)` (critical priority)
  - `searchTodos(keyword: string)` (critical priority)

  *...and 9 more*

#### Refactoring Opportunities (6)
  - **pattern-improvement**: Convert all three functions to parameterized queries, matching getTodoById, updateTodoStatus and deleteTodo.
  - **simplify**: Accept a boolean that matches Todo.completed and bind it as a parameter.

  *...and 4 more*

---

*Generated at 2026-12-13T11:04:10.970Z • Duration: 96752ms*
