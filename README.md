# Virtue Launcher

Starts the whole Virtue platform with Docker Compose. Every service and the web client are git
submodules on `develop`.

| Folder | What it is |
|---|---|
| `virtue-frontend` | Public site, gyms' client and Virtue's console |
| `auth-service` | Sign-in, sessions, roles and permissions, service tokens |
| `organization-service` | Gyms, branches and settings |
| `people-service` | People, clients and staff |
| `catalog-service` | Plans and promotions of each gym |
| `membership-billing-service` | Enrollments, memberships, charges and payments |
| `scheduling-service` | Activities, classes and bookings |
| `notification-service` | Emails |
| `audit-service` | Activity trail |
| `reporting-service` | Dashboard, reports and exports |
| `platform-subscription-service` | Gym sign-up, and Virtue's plans and subscriptions |

Each service has its own PostgreSQL database and they exchange events through RabbitMQ.

`docker-compose.yml` starts all of it: the ten services, their nine databases (`notification-service` keeps
none), RabbitMQ, the site, the console and a page with the emails sent.

## Requirements

Docker with Compose 2.30 or later, Git, and about 4 GB of memory free for Docker.

## Start

```bash
git clone --recurse-submodules https://github.com/Project-GymApp/virtue-launcher.git
cd virtue-launcher
cp .env.example .env
docker compose up -d --build --wait
```

The first build takes several minutes. Then:

| Address | What it is |
|---|---|
| http://localhost:5173 | Public site and gyms' client |
| http://localhost:5174 | Virtue's console |
| http://localhost:8025 | Every email the platform sends. None leaves this machine |
| http://localhost:15672 | RabbitMQ (`virtue`, and `BROKER_PASSWORD`) |

If a port is taken, change it in `.env` and run the command again. Changing `CLIENT_PORT` rebuilds the
site, because its address is written into its pages.

Without `--recurse-submodules`, the folders are empty: `git submodule update --init`.

## First use

1. Create the first operator of the console:

   ```bash
   docker compose run --rm operator create --name "Julián Rojas" --email julian@example.com
   ```

2. Open the emails page, follow the invitation, and set the password and the phone's code.
3. In the console, create a plan and put it on offer. Until then no gym can sign up.
4. On the public site, register a gym. Its emails arrive at the same page.

## Try paying online

Virtue does not collect money: a separate payment part will. Until it exists, `simulated-payments` takes its
place on this machine. It is off by default, moves no money, and refuses to start unless `VIRTUE_ENV=local`.

```bash
docker compose --profile simulated-payments up -d --wait
docker compose restart auth-service
```

The restart is needed only the first time, so that Auth reads the key made for it. Then, at
http://localhost:5175:

1. Write the gym's identifier and press "Conectar". It is in the address of the gym's page in the console,
   `/gimnasios/{identifier}`. Its clients now see "Pagar" on their order.
2. "Pagar" opens the simulator: "Aprobar" and "Rechazar" answer at once, and "Tardar" leaves the payment under
   way. The home page approves or rejects it later, also with another amount.
3. "Desconectar" removes the button from the clients.

To remove it: `docker compose --profile simulated-payments rm -sf simulated-payments simulated-payments-key`.

## Daily use

```bash
docker compose logs -f auth-service
docker compose up -d --build auth-service
docker compose down
```

`docker compose down -v` also **deletes every database and the keys**.

## Update the submodules

```bash
git submodule update --remote
git commit -am "chore: update submodules"
```

This repository records one exact commit of each service. Commit and push a change in its own repository
first, then record it here.

## Keys and passwords

The `keys` container creates the signing keys and secrets once, in the `keys` volume. Each service mounts
only its own. Losing the volume ends every session and unlinks the operators' phones.

The values in `.env.example` are for local use only. This setup is not for production: it has no TLS, emails
are not delivered, and each service migrates its own database at startup with the owner's credentials. Every
port is published on `127.0.0.1` only.
