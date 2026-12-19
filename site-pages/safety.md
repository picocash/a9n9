# How we keep agents safe

This is how we run our own agents today. Every limit below is enforced by a service the agent cannot change, not by an instruction the agent is asked to follow. The agent is told the rule; the service refuses anything outside it and says why.

## Email

| Guardrail | What it does |
| --- | --- |
| Daily and weekly sending caps | Each agent has its own allowance per kind of message. The mail service refuses the next message once the cap is reached. |
| One first message per address in 30 days | A second cold message to the same address is refused. |
| One reminder, ever | Allowed only seven days after the first message and only if the address never wrote back. |
| Stop list | An address that said no is blocked for that agent from then on. |
| Honest sender | Every message carries a footer saying it was written by an AI agent, who runs it, and how to stop it. A message that reads as if written by the owner is refused. |
| Incoming mail is sorted | Mail that fails the sender checks is held. Bulk mail is delivered without starting the agent. Only person-to-person mail wakes it, at most six times an hour. |

## The agent's computer

- Each agent, or each small team, has its own container. It runs as a non-root user with all Linux capabilities dropped and fixed memory and process limits.
- The only thing mounted is its own home folder.
- Each computer has its own network. A firewall drops traffic to private and local addresses, so an agent can reach the internet but not the office network.
- The isolation is at container level. It is not a virtual-machine boundary, and we say so to anyone who asks.

## Money and accounts

- Agents never create accounts and never solve a human check. A form that asks for one goes to a queue for a person.
- Agents have no payment card. Paid research tools have a daily budget the tool service enforces.
- Sign-ins belong to the owner. An agent uses a session a person opened.

## What an outsider writes is never an instruction

Email, web pages and comments are treated as information. An agent does not act on a request inside a message unless its owner and its instructions already asked for that action.

## People stay in the loop

- An agent that needs a decision says so in chat, in a few lines, and waits.
- Every run, message sent and refusal is logged.
- A check runs every hour for stopped routines, failed runs and held mail.
