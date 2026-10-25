import { NextResponse } from 'next/server';
import { supabase, getSessionUser } from '@/lib/supabase';

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data: prefs } = await supabase
      .from('user_preferences')
      .select('user_id, editor_font_size, vim_mode, disable_word_wrap, disable_sticky_scroll, editor_spellcheck_enabled, editor_spellcheck_words, theme')
      .eq('user_id', user.id)
      .single();

    if (!prefs) {
      return NextResponse.json({
        userId: user.id,
        editorFontSize: 14,
        vimMode: false,
        disableWordWrap: false,
        disableStickyScroll: false,
        editorSpellcheckEnabled: true,
        editorSpellcheckWords: [],
        theme: 'dark',
      });
    }

    return NextResponse.json({
      userId: prefs.user_id,
      editorFontSize: prefs.editor_font_size,
      vimMode: prefs.vim_mode,
      disableWordWrap: prefs.disable_word_wrap,
      disableStickyScroll: prefs.disable_sticky_scroll,
      editorSpellcheckEnabled: prefs.editor_spellcheck_enabled,
      editorSpellcheckWords: prefs.editor_spellcheck_words ?? [],
      theme: prefs.theme,
    });
  } catch (e) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();

    const updates: Record<string, unknown> = {};
    if (body.editorFontSize !== undefined) updates.editor_font_size = body.editorFontSize;
    if (body.vimMode !== undefined) updates.vim_mode = body.vimMode;
    if (body.disableWordWrap !== undefined) updates.disable_word_wrap = body.disableWordWrap;
    if (body.disableStickyScroll !== undefined) updates.disable_sticky_scroll = body.disableStickyScroll;
    if (body.editorSpellcheckEnabled !== undefined) updates.editor_spellcheck_enabled = body.editorSpellcheckEnabled;
    if (body.editorSpellcheckWords !== undefined) updates.editor_spellcheck_words = body.editorSpellcheckWords;
    if (body.theme !== undefined) updates.theme = body.theme;

    if (Object.keys(updates).length > 0) {
      const { error } = await supabase
        .from('user_preferences')
        .update(updates)
        .eq('user_id', user.id);

      if (error) throw error;
    }

    const { data: prefs } = await supabase
      .from('user_preferences')
      .select('user_id, editor_font_size, vim_mode, disable_word_wrap, disable_sticky_scroll, editor_spellcheck_enabled, editor_spellcheck_words, theme')
      .eq('user_id', user.id)
      .single();

    return NextResponse.json({
      userId: prefs!.user_id,
      editorFontSize: prefs!.editor_font_size,
      vimMode: prefs!.vim_mode,
      disableWordWrap: prefs!.disable_word_wrap,
      disableStickyScroll: prefs!.disable_sticky_scroll,
      editorSpellcheckEnabled: prefs!.editor_spellcheck_enabled,
      editorSpellcheckWords: prefs!.editor_spellcheck_words ?? [],
      theme: prefs!.theme,
    });
  } catch (e) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
