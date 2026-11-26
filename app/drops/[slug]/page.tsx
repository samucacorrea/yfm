import type { Metadata } from "next";
import { notFound } from "next/navigation";
import "../../portal.css";
import { getCards, getDuelist } from "../../../lib/data";
import { duelists as localDuelists } from "../../../lib/portal-content";
import { DuelistDetail } from "../../components/duelist-detail";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() { return localDuelists.map((duelist) => ({ slug: duelist.slug })); }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const duelist = await getDuelist((await params).slug);
  if (!duelist) notFound();
  const title = `Drops do ${duelist.name}: cartas, taxas e ranks | Yu-Gi-Oh! Forbidden Memories`;
  const description = duelist.answer || duelist.about || `Drops de ${duelist.name} em Yu-Gi-Oh! Forbidden Memories.`;
  const images = duelist.heroImage ? [{ url: duelist.heroImage, alt: duelist.name }] : [];
  return { title, description, alternates: { canonical: `/drops/${duelist.slug}/` }, openGraph: { title, description, url: `/drops/${duelist.slug}/`, images }, twitter: { card: images.length ? "summary_large_image" : "summary", title, description, images: images.map((image) => image.url) } };
}

export default async function DuelistPage({ params }: Props) {
  const slug = (await params).slug;
  const [duelist, cards] = await Promise.all([getDuelist(slug), getCards()]);
  if (!duelist) notFound();
  return <DuelistDetail duelist={duelist} cards={cards} />;
}
