# Gateway OpenAPI schema

`openapi.json` is the gateway's `GET /openapi.json` (roundtable-k8s/roundtable,
`internal/gateway/openapi.go`), taken at the commit in `openapi.commit`. The
dashboard relays several endpoints unchanged, so this is the only description of
their shape. `gatewayOpenapi.test.ts` validates the page fixtures against it.

Refresh it with `./refresh-openapi.sh <gateway-url> <token> <commit-sha>`, or
without a running gateway: in a roundtable checkout dump
`roundTrip(t, withKnights(openAPIService(t, true, true, true, true)))` from a
throwaway test in `internal/gateway` and pipe it through `jq -S .`.
