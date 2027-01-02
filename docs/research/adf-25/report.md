# OpenCode delegation evidence · 1 January 2027

Checked on Linux x64 with OpenCode 2.4.2, the framework at the 2.3.0 candidate and synthetic CSV records. Each run used a disposable home and no credential.

## What was exercised

| Lane | OpenCode process | Provider | Status |
| --- | --- | --- | --- |
| Simulated adapter | No | No | Runs in CI |
| Real process | Yes, 2.4.2 | Fake, on loopback | Run locally, opt-in test |
| Real provider | Yes | Yes | **Not run.** Needs an authorized model, account and spending limit |

The real-process run finished one single assignment, then two independent assignments. The first `encode` attempt failed on purpose before sending anything. Only `encode` received a new signature and a second attempt. The combined check then passed and the result stopped at `ready-for-human-review`. The project files did not change.

| `dispatch/verify` | Value |
| --- | --- |
| Verified / attempts | 3 / 4, with 1 injected failure |
| Repeated passed work | 0 |
| Provider requests | 3, one for each dispatch that reached OpenCode |
| Tools offered to the model | 0 |
| Time for the journey | 15.3 s in the test run, 5.9 s in an earlier run |

Tokens and cost in this lane come from the fake provider. They only show that reported values reach the workflow status.

## Finding: an unapproved second request up to 2.2.0

The 2.1.0 and 2.2.0 adapter ran `opencode --standalone run --model MODEL`. OpenCode 2.4.2 then also asked a model to write a session title. Requests captured on loopback, with dummy keys:

- The title request contained the whole assignment, including the selected file contents.
- With `deepseek/deepseek-chat` it went to the same model. With `openai/gpt-5.2` the capture included a request to another model, `gpt-6-luna-healthcare`, which the policy did not name.
- The signed decision did not mention this request, and its tokens were not recorded.

The 2.0.0 adapter starts the CLI with the same arguments and is expected to behave the same way; that version was not run.

The 2.3.0 adapter passes `--title`, which prevents the request, and `--format json`, which reports usage. The exact arguments are part of the signed decision.

## Reproduce

```sh
node examples/delegate.js
node examples/delegate.js --opencode /absolute/path/to/opencode
ADF_E2E_OPENCODE=/absolute/path/to/opencode node --test test/delegate.test.js
```

## Limits

- The fake provider returns prepared answers. Nothing here measures model quality, real cost or provider availability.
- Only requests to the configured endpoint were captured. Other network access by the OpenCode process, such as fetching its model catalog, was not measured.
- Only OpenCode 2.4.2 was checked. Repeat the opt-in test after upgrading it.
