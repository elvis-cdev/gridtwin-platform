import { NextResponse } from "next/server";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { auth } from "@/lib/auth/server";
import { getDb } from "@/db";
import { organizationMembers, organizations } from "@/db/schema";

const createOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(120),
});

function slugify(value: string) {
  return value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export async function POST(request: Request) {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = createOrganizationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Provide an organization name between 2 and 120 characters." }, { status: 400 });
  }

  const db = getDb();
  const baseSlug = slugify(parsed.data.name) || "workspace";

  try {
    const organization = await db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.user_id', ${session.user.id}, true)`);
      const slug = `${baseSlug}-${crypto.randomUUID().slice(0, 8)}`;
      const [created] = await tx.insert(organizations).values({
        name: parsed.data.name,
        slug,
        ownerUserId: session.user.id,
      }).returning();

      await tx.insert(organizationMembers).values({
        organizationId: created.id,
        userId: session.user.id,
        role: "owner",
      });

      return created;
    });

    return NextResponse.json({ organization }, { status: 201 });
  } catch (error) {
    console.error("Organization creation failed", error);
    return NextResponse.json({ error: "Unable to create organization." }, { status: 500 });
  }
}
