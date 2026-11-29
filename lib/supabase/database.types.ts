// Types that mirror supabase/migrations/ (initial schema + groups + recipe form + scan + translations
// + admin + family sharing).
// Written by hand for now. When the schema changes, update this file
// (later we can generate it automatically with the Supabase CLI).

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type ContentLanguage = "he" | "en";
export type KosherType = "dairy" | "meat" | "pareve";
export type RecipeSourceType = "manual" | "scan" | "import";
export type TagCategory = "protein" | "dish" | "occasion" | "other";
export type GroupRole = "owner" | "member";
export type ScanStatus = "pending" | "succeeded" | "failed";
export type ScanMethod = "direct" | "batch";

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          display_name: string;
          ui_language: ContentLanguage;
          created_at: string;
          updated_at: string;
        };
        // Members may only change their name and language (enforced in the database)
        Insert: {
          id: string;
          display_name?: string;
          ui_language?: ContentLanguage;
        };
        Update: {
          display_name?: string;
          ui_language?: ContentLanguage;
        };
        Relationships: [];
      };
      groups: {
        Row: {
          id: string;
          name: string;
          is_personal: boolean; // the user's private group ("My kitchen")
          created_by: string | null;
          created_at: string;
        };
        // Created by the database: sign-up trigger (personal) or create_family()
        Insert: never;
        Update: never;
        Relationships: [];
      };
      group_members: {
        Row: {
          group_id: string;
          user_id: string;
          role: GroupRole;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      cookbooks: {
        Row: {
          id: string;
          group_id: string;
          title: string;
          author: string | null;
          language: ContentLanguage;
          cover_image_path: string | null;
          notes: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          group_id?: string; // default: my personal group
          title: string;
          author?: string | null;
          language?: ContentLanguage;
          cover_image_path?: string | null;
          notes?: string | null;
        };
        Update: {
          title?: string;
          author?: string | null;
          language?: ContentLanguage;
          cover_image_path?: string | null;
          notes?: string | null;
        };
        Relationships: [];
      };
      source_pages: {
        Row: {
          id: string;
          group_id: string;
          cookbook_id: string | null;
          page_number: number | null;
          image_path: string;
          uploaded_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          group_id?: string; // default: my personal group
          cookbook_id?: string | null;
          page_number?: number | null;
          image_path: string;
        };
        Update: {
          cookbook_id?: string | null;
          page_number?: number | null;
          image_path?: string;
        };
        Relationships: [];
      };
      recipes: {
        Row: {
          id: string;
          group_id: string;
          title: string;
          description: string | null;
          language: ContentLanguage;
          kosher_type: KosherType;
          yield_text: string | null;
          servings: number | null;
          prep_minutes: number | null;
          cook_minutes: number | null;
          total_minutes: number | null;
          notes: string | null;
          cookbook_id: string | null;
          page_number: number | null; // page in the cookbook
          source_note: string | null;
          source_type: RecipeSourceType;
          created_by: string | null;
          updated_by: string | null; // set by a database trigger
          created_at: string;
          updated_at: string;
          deleted_at: string | null; // set = recipe is in the trash
          deleted_by: string | null; // set by a database trigger
        };
        Insert: {
          id?: string;
          group_id?: string; // default: my personal group
          title: string;
          kosher_type: KosherType; // required, no default
          description?: string | null;
          language?: ContentLanguage;
          yield_text?: string | null;
          servings?: number | null;
          prep_minutes?: number | null;
          cook_minutes?: number | null;
          total_minutes?: number | null;
          notes?: string | null;
          cookbook_id?: string | null;
          page_number?: number | null;
          source_note?: string | null;
          source_type?: RecipeSourceType;
        };
        Update: {
          title?: string;
          kosher_type?: KosherType;
          description?: string | null;
          language?: ContentLanguage;
          yield_text?: string | null;
          servings?: number | null;
          prep_minutes?: number | null;
          cook_minutes?: number | null;
          total_minutes?: number | null;
          notes?: string | null;
          cookbook_id?: string | null;
          page_number?: number | null;
          source_note?: string | null;
          source_type?: RecipeSourceType;
          deleted_at?: string | null; // "delete" = move to trash
        };
        Relationships: [
          {
            foreignKeyName: "recipes_cookbook_id_fkey";
            columns: ["cookbook_id"];
            isOneToOne: false;
            referencedRelation: "cookbooks";
            referencedColumns: ["id"];
          },
        ];
      };
      recipe_source_pages: {
        Row: { recipe_id: string; page_id: string; position: number };
        Insert: { recipe_id: string; page_id: string; position?: number };
        Update: { position?: number };
        Relationships: [];
      };
      recipe_ingredients: {
        Row: {
          id: string;
          recipe_id: string;
          position: number;
          section: string | null;
          original_text: string | null;
          quantity: number | null;
          quantity_max: number | null;
          unit: string | null;
          name: string;
          note: string | null;
          is_optional: boolean;
        };
        Insert: {
          id?: string;
          recipe_id: string;
          position: number;
          name: string;
          section?: string | null;
          original_text?: string | null;
          quantity?: number | null;
          quantity_max?: number | null;
          unit?: string | null;
          note?: string | null;
          is_optional?: boolean;
        };
        Update: {
          position?: number;
          name?: string;
          section?: string | null;
          original_text?: string | null;
          quantity?: number | null;
          quantity_max?: number | null;
          unit?: string | null;
          note?: string | null;
          is_optional?: boolean;
        };
        Relationships: [];
      };
      recipe_steps: {
        Row: {
          id: string;
          recipe_id: string;
          position: number;
          section: string | null;
          instruction: string;
        };
        Insert: {
          id?: string;
          recipe_id: string;
          position: number;
          instruction: string;
          section?: string | null;
        };
        Update: {
          position?: number;
          instruction?: string;
          section?: string | null;
        };
        Relationships: [];
      };
      recipe_photos: {
        Row: {
          id: string;
          recipe_id: string;
          image_path: string;
          is_cover: boolean;
          uploaded_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          recipe_id: string;
          image_path: string;
          is_cover?: boolean;
        };
        Update: { image_path?: string; is_cover?: boolean };
        Relationships: [];
      };
      tags: {
        Row: {
          id: string;
          slug: string;
          name_he: string;
          name_en: string;
          category: TagCategory;
          created_at: string;
        };
        Insert: {
          id?: string;
          slug: string;
          name_he: string;
          name_en: string;
          category?: TagCategory;
        };
        Update: {
          slug?: string;
          name_he?: string;
          name_en?: string;
          category?: TagCategory;
        };
        Relationships: [];
      };
      // Her hearts ("My favorites"): only her own rows, only recipes she can see
      favorites: {
        Row: { user_id: string; recipe_id: string; created_at: string };
        Insert: { recipe_id: string; user_id?: string };
        Update: never;
        Relationships: [];
      };
      recipe_tags: {
        Row: { recipe_id: string; tag_id: string };
        Insert: { recipe_id: string; tag_id: string };
        Update: never;
        Relationships: [];
      };
      // Who may use the AI scan. Read-only for users (edited from the dashboard).
      scan_allowances: {
        Row: {
          user_id: string;
          daily_limit: number; // free scans per day (Israel time)
          scan_credits: number; // bought scans, used after daily_limit
          note: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      // Log of every AI call. Written only via start_scan / finish_scan.
      scans: {
        Row: {
          id: string;
          user_id: string;
          group_id: string;
          page_ids: string[]; // in reading order
          method: ScanMethod;
          model: string;
          status: ScanStatus;
          used_credit: boolean;
          error_code: string | null;
          stop_reason: string | null;
          input_tokens: number | null;
          output_tokens: number | null;
          cost_usd: number | null;
          duration_ms: number | null;
          result: Json | null;
          created_at: string;
          finished_at: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      // AI answers waiting for review (20261125100000_scan_drafts.sql).
      // Written via save_scan_draft / mark_scan_recipe_saved; dismissed_at directly.
      scan_drafts: {
        Row: {
          id: string;
          group_id: string;
          page_ids: string[]; // in reading order
          answer: Json; // checked again by the app when read (lib/scan/parse.ts)
          saved: Json; // {"0": "<recipe id>"} — which recipe of the answer was saved
          dismissed_at: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: { dismissed_at?: string | null };
        Relationships: [];
      };
      // A recipe translated to the other site language (migration 20261129100000).
      recipe_translations: {
        Row: {
          recipe_id: string;
          language: ContentLanguage; // translated TO this language
          title: string;
          content: Json; // lib/translate/recipe.ts (TranslatedContent), checked when read
          source_hash: string; // fingerprint of the original when translated
          model: string;
          input_tokens: number | null;
          output_tokens: number | null;
          cost_usd: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          recipe_id: string;
          language: ContentLanguage;
          title: string;
          content: Json;
          source_hash: string;
          model: string;
          input_tokens?: number | null;
          output_tokens?: number | null;
          cost_usd?: number | null;
        };
        Update: Partial<Database["public"]["Tables"]["recipe_translations"]["Insert"]>;
        Relationships: [];
      };
    };
    Views: {
      // Recipes that are not in the trash. The app reads from here by default.
      active_recipes: {
        Row: Database["public"]["Tables"]["recipes"]["Row"];
        Relationships: [];
      };
    };
    Functions: {
      is_group_member: { Args: { p_group_id: string }; Returns: boolean };
      personal_group_id: { Args: Record<string, never>; Returns: string };
      // null = email not registered; otherwise providers, e.g. ["email"], ["google"]
      login_methods: { Args: { p_email: string }; Returns: string[] | null };
      // Saves a whole recipe in one transaction; returns its id.
      // Shape of p_recipe: see lib/recipes/schema.ts (RecipeInput).
      save_recipe: { Args: { p_recipe: Json }; Returns: string };
      // A new answer for these pages (replaces the old one); returns the draft id
      save_scan_draft: { Args: { p_page_ids: string[]; p_answer: Json }; Returns: string };
      // Recipe number p_index (from 0) of the draft's answer was saved
      mark_scan_recipe_saved: {
        Args: { p_draft_id: string; p_index: number; p_recipe_id: string };
        Returns: undefined;
      };
      // Checks the quota and logs a pending scan in one step; returns its id.
      // Errors: SC001 no permission, SC002 quota used up, SC003 bad pages.
      start_scan: { Args: { p_page_ids: string[]; p_model: string }; Returns: string };
      // Records how a scan ended (once). false = not mine / already finished.
      finish_scan: {
        Args: {
          p_scan_id: string;
          p_status: "succeeded" | "failed";
          p_error_code?: string | null;
          p_stop_reason?: string | null;
          p_input_tokens?: number | null;
          p_output_tokens?: number | null;
          p_cost_usd?: number | null;
          p_duration_ms?: number | null;
          p_result?: Json | null;
        };
        Returns: boolean;
      };
      my_scan_quota: {
        Args: Record<string, never>;
        Returns: { allowed: boolean; daily_limit: number; used_today: number; credits: number }[];
      };
      // --- Admin (migration 20261129200000_admin.sql) ---
      // Each admin_* function refuses anyone not in app_admins (error AD001).
      is_admin: { Args: Record<string, never>; Returns: boolean };
      // A paid translation call (p_error null = succeeded). Only users allowed to translate.
      log_translation: {
        Args: {
          p_recipe_id: string;
          p_model: string;
          p_error: string | null;
          p_input_tokens: number | null;
          p_output_tokens: number | null;
          p_cost_usd: number | null;
        };
        Returns: undefined;
      };
      admin_users: {
        Args: Record<string, never>;
        Returns: {
          user_id: string;
          email: string;
          display_name: string;
          provider: string;
          created_at: string;
          last_sign_in_at: string | null;
          is_admin: boolean;
          recipes: number;
          trashed: number;
          books: number;
          scan_allowed: boolean;
          daily_limit: number;
          scan_credits: number;
          scan_note: string | null;
          scans_today: number;
          scans_30d: number;
        }[];
      };
      // p_daily_limit null = take scanning away. AD002 = out of range / no such user.
      admin_set_scan_allowance: {
        Args: { p_user_id: string; p_daily_limit: number | null; p_credits: number | null; p_note: string | null };
        Returns: undefined;
      };
      // Dates as "YYYY-MM-DD" (Israel time, p_to included). Shape: lib/data/admin.ts (AdminUsage)
      admin_usage: { Args: { p_from: string; p_to: string }; Returns: Json };
      admin_tags: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          slug: string;
          name_he: string;
          name_en: string;
          category: "protein" | "dish" | "occasion" | "other";
          recipes: number;
        }[];
      };
      // p_id null = new tag; returns its id. AD002 bad values, AD003 same name exists, AD004 no such tag.
      admin_save_tag: {
        Args: { p_id: string | null; p_name_he: string; p_name_en: string; p_category: string };
        Returns: string;
      };
      admin_delete_tag: { Args: { p_id: string }; Returns: undefined };
      // Shape: lib/data/admin.ts (AdminStorage)
      admin_storage: { Args: Record<string, never>; Returns: Json };

      // ---- Family sharing (20261130100000_family_sharing.sql) ----
      // Errors: FA001..FA022 (see the migration / lib/family/errors.ts)
      is_group_owner: { Args: { p_group_id: string }; Returns: boolean };
      can_edit_recipe: { Args: { p_recipe_id: string }; Returns: boolean };
      my_kitchens: {
        Args: Record<string, never>;
        Returns: { id: string; name: string; is_personal: boolean; role: GroupRole; member_count: number }[];
      };
      create_family: { Args: { p_name: string }; Returns: string };
      rename_family: { Args: { p_group_id: string; p_name: string }; Returns: undefined };
      delete_family: { Args: { p_group_id: string }; Returns: undefined };
      family_members: {
        Args: { p_group_id: string };
        Returns: {
          user_id: string;
          display_name: string;
          role: GroupRole;
          joined_at: string;
          is_me: boolean;
          recipes: number;
        }[];
      };
      set_member_role: { Args: { p_group_id: string; p_user_id: string; p_role: GroupRole }; Returns: undefined };
      remove_member: { Args: { p_group_id: string; p_user_id: string }; Returns: undefined };
      leave_family: { Args: { p_group_id: string }; Returns: undefined };
      // { id, token, expires_at } — the token is returned only here, once
      create_invite: { Args: { p_group_id: string }; Returns: Json };
      revoke_invite: { Args: { p_invite_id: string }; Returns: undefined };
      family_invites: {
        Args: { p_group_id: string };
        Returns: {
          id: string;
          created_at: string;
          expires_at: string;
          used_at: string | null;
          revoked_at: string | null;
          created_by_name: string;
          used_by_name: string;
          token: string | null; // only while the link is open (links made from 30.11)
        }[];
      };
      // { status: ok|member|expired|used|revoked|invalid, family?, invited_by?, group_id? }
      invite_preview: { Args: { p_token: string }; Returns: Json };
      accept_invite: { Args: { p_token: string }; Returns: string };
      // { files: string[], book: none|match|copy }
      move_recipe_plan: { Args: { p_recipe_id: string; p_target: string }; Returns: Json };
      // p_files: { "<old path>": "<new path>" } -> { unused: string[] }
      move_recipe: { Args: { p_recipe_id: string; p_target: string; p_files: Json }; Returns: Json };
      // { files: string[] } (the original stays; the copy's files get new names)
      copy_recipe_plan: { Args: { p_recipe_id: string; p_target: string }; Returns: Json };
      // p_files: { "<old path>": "<new path>" } -> { id: the copy, unused: [] }
      copy_recipe: { Args: { p_recipe_id: string; p_target: string; p_files: Json }; Returns: Json };
      // { files: string[], recipes: number, book: move|match }
      move_cookbook_plan: { Args: { p_cookbook_id: string; p_target: string }; Returns: Json };
      // -> { book_id, unused: string[] }
      move_cookbook: { Args: { p_cookbook_id: string; p_target: string; p_files: Json }; Returns: Json };
      admin_families: {
        Args: Record<string, never>;
        Returns: {
          group_id: string;
          name: string;
          created_at: string;
          members: number;
          managers: number;
          recipes: number;
          open_invites: number;
        }[];
      };
    };
    Enums: {
      content_language: ContentLanguage;
      kosher_type: KosherType;
      recipe_source_type: RecipeSourceType;
      group_role: GroupRole;
    };
    CompositeTypes: Record<string, never>;
  };
};
