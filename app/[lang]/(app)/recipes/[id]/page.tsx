// One recipe. The interface follows the site's language. The recipe's text is
// shown in the site's language too when there is a translation (29.11), with
// "show the original"; otherwise in its own language (an English recipe reads
// left-to-right), with a button to translate it.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RecipeGallery, type GalleryItem } from "@/components/recipe-gallery";
import { CookingProvider, CookingStatus, IngredientChecklist, StepsChecklist } from "@/components/cooking";
import { NoPhotoCard } from "@/components/no-photo-card";
import { BackLink, LinkButton } from "@/components/ui";
import { getTags } from "@/lib/data/common";
import { getRecipe, type RecipeDetails } from "@/lib/data/recipes";
import { dirOf, fmt, localePath, plural } from "@/lib/i18n/config";
import { getI18n } from "@/lib/i18n/server";
import { formatMinutes } from "@/lib/recipes/format";
import { formatQuantity } from "@/lib/recipes/quantity";
import { TrashButton } from "./trash-button";
import { CopyRecipe, MoveRecipe } from "./move-recipe";
import { getUserId } from "@/lib/auth/current-user";
import { getKitchens, profileNames } from "@/lib/data/kitchens";
import { canEdit, hasSeveralKitchens, kitchenName } from "@/lib/family/kitchens";
import { TranslateButton } from "@/components/translate-controls";
import { createClient } from "@/lib/supabase/server";
import type { Locale } from "@/lib/i18n/config";
import { otherLocale, type TranslatableRecipe } from "@/lib/translate/recipe";
import { canTranslate, getRecipeTranslation, type RecipeTranslation } from "@/lib/translate/server";
import { Reveal } from "@/components/reveal";

export async function generateMetadata({ params }: PageProps<"/[lang]/recipes/[id]">): Promise<Metadata> {
  const { id } = await params;
  const recipe = await getRecipe(id);
  if (!recipe) return {};
  const { locale } = await getI18n();
  const translation = recipe.language === locale ? null : await getRecipeTranslation(id, locale, translatable(recipe));
  return { title: translation?.title ?? recipe.title };
}

function translatable(r: RecipeDetails): TranslatableRecipe {
  return {
    title: r.title,
    description: r.description,
    yield_text: r.yield_text,
    source_note: r.source_note,
    notes: r.notes,
    ingredients: r.ingredients.map((i) => ({ section: i.section, unit: i.unit, name: i.name, note: i.note })),
    steps: r.steps.map((s) => ({ section: s.section, instruction: s.instruction })),
  };
}

// The recipe with its text in translation (amounts, times, photos: the same)
function inTranslation(r: RecipeDetails, tr: RecipeTranslation, locale: Locale): RecipeDetails {
  const c = tr.content;
  return {
    ...r,
    language: locale,
    title: tr.title,
    description: c.description,
    yield_text: c.yield_text,
    source_note: c.source_note,
    notes: c.notes,
    ingredients: r.ingredients.map((i, k) => ({ ...i, ...c.ingredients[k] })),
    steps: r.steps.map((st, k) => ({ ...st, ...c.steps[k] })),
  };
}

// Items with the same heading, in order: [{ section, items }]
function bySection<T extends { section: string | null }>(items: T[]) {
  const groups: { section: string | null; items: T[] }[] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last && last.section === item.section) last.items.push(item);
    else groups.push({ section: item.section, items: [item] });
  }
  return groups;
}

async function RecipeView({ params, searchParams }: PageProps<"/[lang]/recipes/[id]">) {
  const { id } = await params;
  const [{ locale, t }, original, tags, query, kitchens, userId] = await Promise.all([
    getI18n(),
    getRecipe(id),
    getTags(),
    searchParams,
    getKitchens(),
    getUserId(),
  ]);
  if (!original) notFound();

  // ---- Whose kitchen, who added it, may she change it ----
  const kitchen = kitchens.find((k) => k.id === original.group_id);
  const editable = canEdit({ groupId: original.group_id, authorId: original.created_by }, userId, kitchens);
  const otherKitchens = kitchens.filter((k) => k.id !== original.group_id);
  const byOther = original.created_by !== null && original.created_by !== userId;
  const authorName = byOther ? (await profileNames([original.created_by])).get(original.created_by!) : undefined;
  const kitchenLine = [
    kitchen && hasSeveralKitchens(kitchens) ? kitchenName(kitchen, t.family) : null,
    authorName ? fmt(t.family.addedBy, { name: authorName }) : null,
  ].filter(Boolean);

  // ---- Translation into the site's language ----
  const foreign = original.language !== locale;
  const wantOriginal = query.original === "1";
  const [translation, aiTranslate] = foreign
    ? await Promise.all([
        getRecipeTranslation(original.id, locale, translatable(original)),
        createClient().then(canTranslate),
      ])
    : [null, false];
  const recipe = translation && !wantOriginal ? inTranslation(original, translation, locale) : original;
  const recipeHref = localePath(locale, `/recipes/${original.id}`);
  const translateButton = (again: boolean) => (
    <TranslateButton
      recipeId={original.id}
      mode={aiTranslate ? "ai" : "browser"}
      from={original.language}
      to={otherLocale(original.language)}
      again={again}
    />
  );
  const linkLook = "rounded-field text-ink underline decoration-line underline-offset-4 hover:decoration-ink";
  const translationLine = foreign && (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-faint">
      {translation && !wantOriginal ? (
        <>
          <span>{t.translation.translatedFrom}</span>
          {!translation.fresh && <span className="text-notice">{t.translation.stale}</span>}
          <Link href={`${recipeHref}?original=1`} className={linkLook}>
            {t.translation.showOriginal}
          </Link>
          {!translation.fresh && translateButton(true)}
        </>
      ) : translation ? (
        <>
          <span>{t.translation.written}</span>
          <Link href={recipeHref} className={linkLook}>
            {t.translation.showTranslation}
          </Link>
        </>
      ) : (
        <>
          <span>{t.translation.written}</span>
          {translateButton(false)}
        </>
      )}
    </p>
  );

  const dir = dirOf(recipe.language);
  const content = { lang: recipe.language, dir };
  const tagNames = tags
    .filter((tag) => recipe.tagIds.includes(tag.id))
    .map((tag) => ({ id: tag.id, name: locale === "he" ? tag.name_he : tag.name_en }));
  // Dish photos first (main photo first), then the cookbook pages it was scanned from
  const gallery: GalleryItem[] = [
    ...recipe.photos.map((p) => ({ key: p.path, kind: "dish" as const, url: p.url, thumbUrl: p.thumbUrl })),
    ...recipe.sourcePages.map((p) => ({ key: p.id, kind: "page" as const, url: p.url, thumbUrl: p.thumbUrl })),
  ];

  const times = [
    { label: t.recipe.prep, value: recipe.prep_minutes },
    { label: t.recipe.cook, value: recipe.cook_minutes },
    { label: t.recipe.total, value: recipe.total_minutes },
  ].filter((x): x is { label: string; value: number } => x.value !== null);

  const body = (
    // @container: ingredients and method sit side by side when the column is wide enough
    <article className="@container flex min-w-0 flex-col gap-10">
      {/* ---- Labels, title, description, source ---- */}
      <header className="flex flex-col gap-5">
        <div className="flex items-center justify-between gap-4">
          <p className="flex flex-wrap items-center gap-x-2.5 text-[13px] tracking-[0.12em] text-gold">
            <span>{t.kosher[recipe.kosher_type]}</span>
            {tagNames.map((tag) => (
              <span key={tag.id} className="flex items-center gap-2.5">
                <span aria-hidden="true">·</span>
                <Link href={`${localePath(locale)}?tags=${tag.id}`} className="hover:text-ink">
                  {tag.name}
                </Link>
              </span>
            ))}
          </p>
          {editable && (
            <LinkButton href={localePath(locale, `/recipes/${recipe.id}/edit`)} variant="secondary" size="sm">
              <PencilIcon />
              {t.common.edit}
            </LinkButton>
          )}
        </div>
        <h1 {...content} className="font-serif text-[40px] font-normal leading-[1.08] tracking-tight @2xl:text-[56px]">
          {recipe.title}
        </h1>
        {recipe.description && (
          <p {...content} className="max-w-2xl text-[17px] leading-relaxed text-ink-soft">
            {recipe.description}
          </p>
        )}
        <SourceText recipe={recipe} />
        {kitchenLine.length > 0 && (
          <p className="text-[13px] tracking-wide text-ink-faint">{kitchenLine.join(" · ")}</p>
        )}
        {translationLine}
      </header>

      {/* ---- Amount and time ---- */}
      {(recipe.yield_text || recipe.servings || times.length > 0) && (
        <dl className="flex flex-wrap gap-x-10 gap-y-4 border-y border-line py-5 sm:gap-x-14">
          {(recipe.yield_text || recipe.servings) && (
            <div className="flex flex-col gap-1">
              <dt className="text-[12px] tracking-[0.12em] text-gold">{t.recipe.amount}</dt>
              {/* "As written" in the recipe's language; servings in the site's */}
              <dd className="font-serif text-[22px]">
                {recipe.yield_text && <bdi {...content}>{recipe.yield_text}</bdi>}
                {recipe.yield_text && recipe.servings && " · "}
                {recipe.servings && <bdi>{plural(recipe.servings, t.recipe.servingsOne, t.recipe.servingsOther)}</bdi>}
              </dd>
            </div>
          )}
          {times.map((time) => (
            <div key={time.label} className="flex flex-col gap-1">
              <dt className="text-[12px] tracking-[0.12em] text-gold">{time.label}</dt>
              <dd className="font-serif text-[22px]">{formatMinutes(time.value, t.time)}</dd>
            </div>
          ))}
        </dl>
      )}

      {/* ---- Ingredients + method ---- */}
      {(recipe.ingredients.length > 0 || recipe.steps.length > 0) && (
        <CookingProvider recipeId={recipe.id} ingredients={recipe.ingredients.length} steps={recipe.steps.length}>
        <div
          {...content}
          className={
            "grid items-start gap-10 @2xl:gap-12 " +
            (recipe.ingredients.length > 0 && recipe.steps.length > 0
              ? "@2xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
              : "")
          }
        >
          {recipe.ingredients.length > 0 && (
            <section className="flex flex-col gap-3">
              <div lang={locale} dir={dirOf(locale)} className="flex items-baseline justify-between gap-3">
                <h2 className="font-serif text-[28px] font-normal">{t.recipeForm.sectionIngredients}</h2>
                <CookingStatus kind="ing" hint={t.recipe.tapToCheck} />
              </div>
              <IngredientChecklist
                optionalLabel={t.recipe.optional}
                groups={bySection(recipe.ingredients.map((ing, index) => ({ ...ing, index }))).map((group) => ({
                  section: group.section,
                  items: group.items.map((ing) => {
                    const qty = formatQuantity(ing.quantity, ing.quantity_max);
                    return {
                      index: ing.index,
                      amount: [qty, ing.unit].filter(Boolean).join(" "),
                      name: ing.name,
                      note: ing.note,
                      optional: ing.is_optional,
                    };
                  }),
                }))}
              />
            </section>
          )}

          {recipe.steps.length > 0 && (
            <section className="flex flex-col gap-5">
              <div lang={locale} dir={dirOf(locale)} className="flex items-baseline justify-between gap-3">
                <h2 className="font-serif text-[28px] font-normal">{t.recipeForm.sectionSteps}</h2>
                <CookingStatus kind="steps" hint={t.recipe.tapStep} />
              </div>
              <StepsChecklist
                groups={bySection(recipe.steps.map((step, index) => ({ ...step, index }))).map((group) => ({
                  section: group.section,
                  items: group.items.map((step) => ({ index: step.index, text: step.instruction })),
                }))}
              />
            </section>
          )}
        </div>
        </CookingProvider>
      )}

      {/* ---- Notes ---- */}
      {recipe.notes && (
        <section className="flex flex-col gap-2 border-t border-line pt-8">
          <h2 className="font-serif text-[22px] font-normal">{t.recipeForm.sectionNotes}</h2>
          <p {...content} className="max-w-2xl whitespace-pre-line text-[16px] leading-relaxed text-ink-soft">
            {recipe.notes}
          </p>
        </section>
      )}

      {/* ---- Rarely needed: at the end, out of the way. Copy: everyone who sees
           it (and has another kitchen); trash and move: who may change it ---- */}
      {(editable || otherKitchens.length > 0) && (
        <div className="flex flex-wrap items-center gap-x-8 gap-y-4 border-t border-line pt-6">
          {editable && <TrashButton id={recipe.id} />}
          {editable && <MoveRecipe recipeId={recipe.id} targets={otherKitchens} />}
          <CopyRecipe recipeId={recipe.id} targets={otherKitchens} />
        </div>
      )}
    </article>
  );

  // The recipe on the start side (right in Hebrew, left in English), the photo on
  // the end side, staying in view while scrolling. Narrower: the photo on top.
  // No photo yet: an elegant card in its place, so every recipe has the same shape.
  return (
    <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16 xl:gap-20">
      {body}
      <aside aria-label={t.recipe.photos} className="order-first min-w-0 lg:sticky lg:top-[calc(var(--spacing-header)+2rem)] lg:order-none">
        {gallery.length > 0 ? (
          <RecipeGallery items={gallery} title={recipe.title} />
        ) : (
          <NoPhotoCard
            title={recipe.title}
            lang={recipe.language}
            text={t.recipe.noPhotoYet}
            action={editable ? t.recipe.addPhoto : undefined}
            href={editable ? localePath(locale, `/recipes/${recipe.id}/edit`) : undefined}
          />
        )}
      </aside>
    </div>
  );
}

function PencilIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 20h4L19 9l-4-4L4 16v4z" />
      <path d="M14 6l4 4" />
    </svg>
  );
}

async function SourceText({ recipe }: { recipe: RecipeDetails }) {
  const { locale, t } = await getI18n();
  if (recipe.book) {
    return (
      <p className="text-[15px] text-ink-soft">
        <Link
          href={`${localePath(locale)}?book=${recipe.book.id}`}
          className="text-ink underline decoration-line decoration-1 underline-offset-4 hover:decoration-ink"
        >
          {fmt(t.recipe.fromBook, { book: recipe.book.title })}
        </Link>
        {recipe.page_number && <> · {fmt(t.recipe.page, { n: recipe.page_number })}</>}
      </p>
    );
  }
  if (recipe.source_note) {
    return (
      <p lang={recipe.language} dir={dirOf(recipe.language)} className="text-[15px] text-ink-soft">
        {recipe.source_note}
      </p>
    );
  }
  return null;
}

function RecipeSkeleton() {
  return (
    <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16 xl:gap-20" aria-hidden="true">
      <div className="flex flex-col gap-5">
        <div className="h-4 w-40 animate-pulse rounded-full bg-brand-tint" />
        <div className="h-14 w-3/4 animate-pulse rounded-xl bg-brand-tint" />
        <div className="h-5 w-1/2 animate-pulse rounded-full bg-brand-tint" />
      </div>
      <div className="order-first aspect-[4/5] animate-pulse rounded-photo bg-brand-tint lg:order-none" />
    </div>
  );
}

export default async function RecipePage(props: PageProps<"/[lang]/recipes/[id]">) {
  const { locale, t } = await getI18n();
  return (
    <>
      <BackLink href={localePath(locale)}>{t.recipe.allRecipes}</BackLink>
      <Suspense fallback={<Reveal out><RecipeSkeleton /></Reveal>}>
        <Reveal>
          <RecipeView {...props} />
        </Reveal>
      </Suspense>
    </>
  );
}
