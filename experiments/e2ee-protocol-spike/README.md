# E2EE protocol spike

This directory is disposable, non-production, and non-shipping. It has no
workspace registration and no production dependency may import it.

No protocol package is installed. Legal/support review is a prerequisite for
libsignal, and Orrbit has no approved Rust/WASM/native bridge or atomic protocol
store for either MLS candidate. The honest technical result is therefore
`BLOCKED_NOT_RUN`, not a mock protocol demonstration.

Run:

```sh
npm test
```

This checks isolation, mock-only transport, and the completeness/honesty of the
result matrix. It does not claim protocol validation.
