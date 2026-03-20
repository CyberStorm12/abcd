import { PrismaClient, Role, ProductStatus, CouponScope, CouponType, PaymentMethod, PaymentStatus, OrderStatus, ShipmentMethod, ShipmentStatus, ShipmentZone, BannerStatus } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  await prisma.couponUsage.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.shipment.deleteMany();
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.review.deleteMany();
  await prisma.cartItem.deleteMany();
  await prisma.cart.deleteMany();
  await prisma.wishlist.deleteMany();
  await prisma.inventory.deleteMany();
  await prisma.productVariantMap.deleteMany();
  await prisma.productVariant.deleteMany();
  await prisma.productImage.deleteMany();
  await prisma.product.deleteMany();
  await prisma.coupon.deleteMany();
  await prisma.banner.deleteMany();
  await prisma.brand.deleteMany();
  await prisma.category.deleteMany();
  await prisma.store.deleteMany();
  await prisma.vendor.deleteMany();
  await prisma.vendorApplication.deleteMany();
  await prisma.address.deleteMany();
  await prisma.userProfile.deleteMany();
  await prisma.account.deleteMany();
  await prisma.session.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.siteSetting.deleteMany();
  await prisma.user.deleteMany();

  const passwordHash = await bcrypt.hash("Pass1234!", 12);

  const electronics = await prisma.category.create({ data: { name: "Electronics", slug: "electronics" } });
  const fashion = await prisma.category.create({ data: { name: "Fashion", slug: "fashion" } });
  await prisma.category.create({ data: { name: "Home & Living", slug: "home-living" } });

  const walton = await prisma.brand.create({ data: { name: "Walton", slug: "walton" } });
  const aarong = await prisma.brand.create({ data: { name: "Aarong", slug: "aarong" } });

  const admin = await prisma.user.create({
    data: {
      name: "Admin User",
      email: "admin@banglabazaar.test",
      passwordHash,
      role: Role.ADMIN,
      profile: { create: { bio: "Marketplace administrator" } }
    }
  });

  const vendorUser = await prisma.user.create({
    data: {
      name: "Dhaka Gadgets",
      email: "vendor@banglabazaar.test",
      passwordHash,
      role: Role.VENDOR,
      phone: "+8801712345678",
      profile: { create: { bio: "Trusted electronics seller from Dhaka" } },
      vendor: {
        create: {
          storeName: "Dhaka Gadgets",
          slug: "dhaka-gadgets",
          description: "Original gadgets, phones and accessories.",
          isApproved: true,
          store: { create: { supportEmail: "support@dhakagadgets.test", supportPhone: "+8801712345678" } }
        }
      }
    },
    include: { vendor: true }
  });

  const customer = await prisma.user.create({
    data: {
      name: "Nusrat Jahan",
      email: "customer@banglabazaar.test",
      passwordHash,
      role: Role.CUSTOMER,
      phone: "+8801812345678",
      profile: { create: { bio: "Regular shopper from Mirpur" } },
      addresses: {
        create: {
          label: "Home",
          recipientName: "Nusrat Jahan",
          recipientPhone: "+8801812345678",
          division: "Dhaka",
          district: "Dhaka",
          upazila: "Mirpur",
          area: "Mirpur DOHS",
          postalCode: "1216",
          detailedAddress: "House 12, Road 4, Mirpur DOHS",
          isDefault: true
        }
      }
    },
    include: { addresses: true }
  });

  const product1 = await prisma.product.create({
    data: {
      vendorId: vendorUser.vendor!.id,
      categoryId: electronics.id,
      brandId: walton.id,
      name: "Walton Primo NX4",
      slug: "walton-primo-nx4",
      sku: "WAL-NX4-001",
      shortDescription: "Bangladesh-ready smartphone with smooth performance.",
      description: "A premium demo smartphone listing with long battery life, vivid display and fast delivery support inside Bangladesh.",
      specifications: { ram: "8GB", storage: "128GB", battery: "5000mAh" },
      basePrice: 18999,
      compareAtPrice: 20999,
      ratingAverage: 4.5,
      ratingCount: 12,
      status: ProductStatus.PUBLISHED,
      isFeatured: true,
      isFlashSale: true,
      flashSalePrice: 17999,
      images: {
        create: [
          { url: "/uploads/demo-phone-1.png", alt: "Walton Primo NX4 front" },
          { url: "/uploads/demo-phone-2.png", alt: "Walton Primo NX4 back", sortOrder: 1 }
        ]
      },
      inventories: { create: { quantity: 35, reorderLevel: 5 } }
    }
  });

  const product2 = await prisma.product.create({
    data: {
      vendorId: vendorUser.vendor!.id,
      categoryId: fashion.id,
      brandId: aarong.id,
      name: "Handcrafted Panjabi",
      slug: "handcrafted-panjabi",
      sku: "AAR-PAN-001",
      shortDescription: "Festival-ready cotton Panjabi.",
      description: "A premium Panjabi with comfortable fabric and elegant embroidery, designed for Bangladesh festive shopping.",
      specifications: { material: "Cotton", fit: "Regular" },
      basePrice: 2490,
      compareAtPrice: 2990,
      ratingAverage: 4.8,
      ratingCount: 8,
      status: ProductStatus.PUBLISHED,
      isFeatured: true,
      images: { create: [{ url: "/uploads/demo-panjabi.png", alt: "Handcrafted Panjabi" }] },
      inventories: { create: { quantity: 20, reorderLevel: 4 } }
    }
  });

  await prisma.banner.createMany({
    data: [
      {
        title: "Ramadan Savings Week",
        subtitle: "Save big on curated Bangladesh essentials",
        image: "/uploads/banner-1.png",
        href: "/shop",
        position: "home-hero",
        status: BannerStatus.ACTIVE,
        sortOrder: 1
      },
      {
        title: "Vendor Growth Program",
        subtitle: "Start selling nationwide",
        image: "/uploads/banner-2.png",
        href: "/vendors",
        position: "home-middle",
        status: BannerStatus.ACTIVE,
        sortOrder: 2
      }
    ]
  });

  await prisma.coupon.create({
    data: {
      code: "WELCOME200",
      title: "Welcome Offer",
      type: CouponType.FIXED,
      scope: CouponScope.GLOBAL,
      value: 200,
      minimumSpend: 2000,
      startsAt: new Date(),
      endsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      isActive: true
    }
  });

  const order = await prisma.order.create({
    data: {
      userId: customer.id,
      vendorId: vendorUser.vendor!.id,
      addressId: customer.addresses[0].id,
      orderNumber: "BB-20260320-1001",
      status: OrderStatus.CONFIRMED,
      subtotal: 18999,
      discountAmount: 200,
      shippingAmount: 70,
      totalAmount: 18869,
      paymentMethod: PaymentMethod.COD,
      items: {
        create: [
          {
            productId: product1.id,
            productName: product1.name,
            sku: product1.sku,
            quantity: 1,
            unitPrice: 18999,
            totalPrice: 18999
          }
        ]
      },
      payment: {
        create: {
          provider: PaymentMethod.COD,
          status: PaymentStatus.PENDING,
          amount: 18869,
          transactionReference: "COD-BB-1001"
        }
      },
      shipment: {
        create: {
          method: ShipmentMethod.STANDARD,
          zone: ShipmentZone.INSIDE_DHAKA,
          status: ShipmentStatus.READY_TO_SHIP,
          estimatedStartDays: 1,
          estimatedEndDays: 2,
          trackingNumber: "DHK123456"
        }
      }
    }
  });

  await prisma.review.create({
    data: {
      userId: customer.id,
      productId: product1.id,
      orderId: order.id,
      rating: 5,
      title: "Worth the price",
      comment: "Fast delivery in Dhaka and solid overall performance.",
      isApproved: true
    }
  });

  await prisma.cart.create({
    data: {
      userId: customer.id,
      items: {
        create: [{ productId: product2.id, quantity: 1, unitPrice: 2490 }]
      }
    }
  });

  await prisma.wishlist.create({ data: { userId: customer.id, productId: product1.id } });

  await prisma.siteSetting.createMany({
    data: [
      { key: "shipping", value: { insideDhaka: 70, outsideDhaka: 120, expressDhaka: 120, expressOutsideDhaka: 180, freeShippingThreshold: 3000 } },
      { key: "branding", value: { siteName: "BanglaBazaar", currency: "BDT", currencySymbol: "৳" } }
    ]
  });

  console.log({ admin: admin.email, vendor: vendorUser.email, customer: customer.email });
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
