# BanglaBazaar

BanglaBazaar is a Bangladesh-localized multivendor ecommerce marketplace scaffold built with Next.js App Router, TypeScript, Prisma, MySQL and Auth.js.

## What is included now

- Next.js App Router foundation
- Premium storefront shell
- Shop, product, cart, checkout, login and register routes
- Customer, vendor and admin dashboard entry pages
- Comprehensive Prisma schema for multivendor commerce
- Bangladesh address and shipping-ready data model
- Auth.js credentials strategy setup
- Seed data with Bangladesh demo users and products
- Tailwind-based original design system

## Tech stack

- Next.js 15
- React 19
- TypeScript
- Tailwind CSS
- Prisma + MySQL
- Auth.js / NextAuth
- Zod
- React Hook Form
- TanStack Query
- Zustand

## Demo credentials

- Admin: `admin@banglabazaar.test` / `Pass1234!`
- Vendor: `vendor@banglabazaar.test` / `Pass1234!`
- Customer: `customer@banglabazaar.test` / `Pass1234!`

## Kali Linux setup

```bash
sudo service mysql start
mysql -u root -p
CREATE DATABASE bd_marketplace;
exit

cp .env.example .env
npm install
npx prisma generate
npx prisma migrate dev --name init
npm run prisma:seed
npm run dev
```

## Environment variables

See `.env.example`.

## Important note

This zip is Phase 1 + initial Phase 2 scaffold. The architecture, schema and route foundation are ready, but the full end-to-end marketplace still needs subsequent implementation for complete buyer, vendor and admin workflows.
"# abcd" 
"# bnm" 
