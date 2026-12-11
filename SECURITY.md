# Security Policy

## Supported deployment

The supported production deployment is the Cloudflare Pages project maintained from the `main` branch.

## Reporting a vulnerability

Please do not publish exploitable details, credentials, tokens, customer data, or proof-of-concept attacks in a public issue.

Use GitHub's private vulnerability reporting for this repository when it is enabled. If private reporting is unavailable, contact the repository maintainer privately through the maintainer's GitHub profile and include:
- affected component and deployment;
- impact and conditions required to reproduce;
- a minimal reproduction that does not access real customer data or mutate production;
- any suggested mitigation.

## Handling rules

- Never test by purchasing, debiting wallets, approving orders, or changing supplier/finance production data.
- Never include secrets, session cookies, customer identifiers, or personal data in logs or CI artifacts.
- Security fixes should include a regression test and a documented deployment/rollback plan.
