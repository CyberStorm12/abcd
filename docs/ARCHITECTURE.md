# BanglaBazaar Architecture

## Final recommended architecture

- **Next.js App Router** for mixed server/client rendering
- **Domain-driven folders** under `src/features` and `src/server`
- **Prisma + MySQL** as the transactional source of truth
- **Auth.js credentials auth** with role-aware middleware
- **Service/repository split** for business logic reuse
- **Bangladesh localization layer** for BDT pricing, address structure and shipping rules
- **Payment abstraction** with COD now and SSLCommerz/bKash/Nagad/Rocket next
- **Upload abstraction** with local disk in development and cloud adapter later

## Complete feature map

### Buyer storefront
- Homepage
- Search / category / brand browsing
- Product details
- Cart and checkout
- Coupon application
- Order history and tracking
- Wishlist
- Reviews
- Notifications

### Vendor
- Vendor application
- Shop profile
- Product CRUD
- Variant and inventory management
- Coupon management
- Order management
- Earnings and payout requests
- Basic analytics

### Admin
- Dashboard analytics
- User and vendor management
- Vendor approvals
- Product moderation
- Category / brand / banner CRUD
- Order and review moderation
- Site, shipping and payment settings
- Audit logs and reports

## Prisma schema plan

Core entities:
- Identity: User, UserProfile, Account, Session, VerificationToken
- Geography and fulfillment: Address, Shipment, SiteSetting
- Vendor domain: Vendor, VendorApplication, Store, PayoutRequest
- Catalog: Category, Brand, Product, ProductImage, ProductVariant, VariantAttribute, VariantValue, ProductVariantMap, Inventory
- Commerce: Cart, CartItem, Wishlist, Order, OrderItem, Payment, Coupon, CouponUsage, Review
- Platform operations: Banner, Notification, AuditLog

## Route map

### Public
- /
- /shop
- /shop/category/[slug]
- /shop/brand/[slug]
- /product/[slug]
- /vendors
- /vendor/[slug]
- /cart
- /checkout
- /track-order
- /about
- /contact

### Auth
- /login
- /register
- /forgot-password
- /reset-password

### Customer
- /account
- /account/profile
- /account/orders
- /account/orders/[id]
- /account/addresses
- /account/wishlist
- /account/reviews
- /account/notifications

### Vendor
- /vendor-dashboard
- /vendor-dashboard/products
- /vendor-dashboard/products/new
- /vendor-dashboard/products/[id]/edit
- /vendor-dashboard/orders
- /vendor-dashboard/coupons
- /vendor-dashboard/earnings
- /vendor-dashboard/settings

### Admin
- /admin
- /admin/users
- /admin/vendors
- /admin/products
- /admin/categories
- /admin/brands
- /admin/orders
- /admin/coupons
- /admin/banners
- /admin/settings
- /admin/reviews
- /admin/reports

## Folder structure

- `src/app` route tree and layouts
- `src/components` UI and shared layout pieces
- `src/features` domain-level UI blocks
- `src/lib` generic helpers and db client
- `src/server/actions` server actions
- `src/server/repositories` database access layer
- `src/server/services` business rules like shipping/payment
- `src/server/auth` auth configuration and helpers
- `src/config` runtime-safe config
- `src/constants` route and enum helpers
- `prisma` schema and seed

## Implementation roadmap

### Phase 1
Architecture, route design, schema planning, folder system.

### Phase 2
Project bootstrap, Tailwind, Auth.js, Prisma, base layouts, shared UI and seed.

### Phase 3
Storefront browsing, product listing/detail, search, filter, wishlist and cart.

### Phase 4
Checkout, COD flow, order placement, order history and tracking.

### Phase 5
Vendor onboarding, product CRUD, coupons, earnings and payout requests.

### Phase 6
Admin control center, moderation, settings and reporting.

### Phase 7
Testing, QA checklist, docs, deployment hardening and polish.
