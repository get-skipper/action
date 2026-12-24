# Skipper Quarantine Report

Runs [Skipper doctor](https://github.com/get-skipper/doctor), uploads `skipper-report.json` and keeps **one** pull request comment with the disabled tests and those expiring this week. Works with every Skipper port, because the lists are read from the spreadsheet.

## Usage

```yaml
on: pull_request
permissions:
  contents: read
  pull-requests: write
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - run: npm test # your tests; they write skipper-report.json
      - uses: get-skipper/action@v1
        if: always()
        with:
          spreadsheet-id: ${{ secrets.SKIPPER_SPREADSHEET_ID }}
          credentials: ${{ secrets.GOOGLE_CREDS_B64 }}
```

| Input | Default | Purpose |
|---|---|---|
| `spreadsheet-id` | required | Spreadsheet ID |
| `credentials` | required | Base64-encoded service account JSON |
| `sheet-name` | first tab | Sheet tab |
| `reference-sheets` | — | Comma-separated reference tabs |
| `report-path` | `skipper-report.json` | Report to upload, if it exists |
| `artifact-name` | `skipper-report` | Must be unique per matrix job |

## Behaviour

- **Read-only credentials** are enough. The "Write permission" warning appears in the comment but does not fail the job.
- The job fails only when doctor reports an error.
- **Test IDs appear in the comment.** On a public repository they are public.
- **Pull requests from forks** get no secrets, so doctor cannot run there. Skip the step with `if: github.event.pull_request.head.repo.full_name == github.repository`.
- Run it in one job per sheet: parallel jobs could each create a comment.
- On non-PR events the same text goes to the job summary.

## License

MIT
