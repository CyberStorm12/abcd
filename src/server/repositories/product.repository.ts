import { db } from "@/lib/db";

export async function getFeaturedProducts() {
  return db.product.findMany({
    where: { status: "PUBLISHED" },
    include: { vendor: true, images: { take: 1 } },
    orderBy: { createdAt: "desc" },
    take: 8
  });
}

export async function getProductBySlug(slug: string) {
  return db.product.findUnique({
    where: { slug },
    include: {
      vendor: true,
      category: true,
      brand: true,
      images: true,
      inventories: true,
      reviews: { where: { isApproved: true }, include: { user: true } }
    }
  });
}

export async function getShopProducts() {
  return db.product.findMany({
    where: { status: "PUBLISHED" },
    include: { vendor: true, images: { take: 1 } },
    orderBy: { createdAt: "desc" }
  });
}
