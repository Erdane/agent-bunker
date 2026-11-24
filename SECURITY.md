# Security

Please do not open a public issue for a security problem. Report it privately through
GitHub: **Security → Report a vulnerability** on this repository. You will get an answer
there.

Useful to include: what an attacker can do, the mode it affects (open mode on localhost,
or token mode on a server), and the steps to reproduce it.

In scope: anything that lets someone read the agent stream or the ledger, push events,
or run code without the token, from another machine or from a web page in the user's
browser. Out of scope: someone who already holds the token, or already has access to the
machine running the agents.
