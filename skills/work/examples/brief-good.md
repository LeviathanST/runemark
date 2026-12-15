# Good brief

- task: Reject expired session tokens on the login route.
- why: Expired tokens still open a session, so a stolen token works forever.
- context: `src/auth/session.ts:42`, `test/auth/session.test.ts`, issue #12.
- out: Do not change token format or refresh flow.
- open: none.
- verify:
  - V1. agent. An expired token returns 401 with `token_expired`. Evidence: `bun test test/auth/session.test.ts`.
  - V2. human. The error message is safe to show to a user. Evidence: human reads the response.
