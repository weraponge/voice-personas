/*
 * The secretary: a character who keeps the user's notes, to-dos and schedule
 * and remembers how they like things.
 *
 * This file adds the role to VA.roles (see persona.js for what a role holds):
 * how a secretary is worked out, what a secretary is told on a call (English
 * and Thai), and the tools that read and write the notebook (notebook.js).
 *
 * Everything the secretary says about the schedule comes from the notebook:
 * it is written into the instruction when a call connects, and the tools
 * return it as it is at that moment. Dates go in and out as YYYY-MM-DD so the
 * model never has to do calendar arithmetic; the tools hand it the dates.
 */
(function () {
  'use strict';

  const VA = window.VA;
  const kit = VA.persona.kit;
  const book = VA.notebook;
  const text = kit.text, quoted = kit.quoted, NOTE = kit.NOTE, END = kit.END_TOOL, SAVE = kit.SAVE_TOOL;

  const AHEAD_DAYS = 14;                               // how far ahead the schedule in the instruction looks
  const SHOWN = { events: 30, tasks: 25, notes: 12 };  // most entries written into the instruction
  const BRIEF = 5;                                     // most entries named in the greeting

  /* ───────── Saying days ───────── */

  function dayName(dateIso, th) {
    const d = book.toDate(dateIso);
    if (!d) return dateIso;
    const o = { weekday: 'long', day: 'numeric', month: 'long' };
    if (d.getFullYear() !== new Date().getFullYear()) o.year = 'numeric';
    try { return d.toLocaleDateString(th ? 'th-TH-u-ca-buddhist' : 'en-GB', o); } catch (e) { return dateIso; }
  }

  function near(dateIso, th) {
    const t = book.today();
    if (dateIso === t) return th ? 'วันนี้' : 'today';
    if (dateIso === book.addDays(t, 1)) return th ? 'พรุ่งนี้' : 'tomorrow';
    if (dateIso === book.addDays(t, -1)) return th ? 'เมื่อวาน' : 'yesterday';
    return '';
  }

  /** "2026-12-17 Thursday 17 December (tomorrow)": the date for the tools, then the way to say it. */
  function dayFull(dateIso, th) {
    const rel = near(dateIso, th);
    return dateIso + ' ' + dayName(dateIso, th) + (rel ? ' (' + rel + ')' : '');
  }

  /* ───────── Notebook entries as lines for the model ───────── */

  function eventLine(e, th) {
    const time = e.time ? e.time + (e.end ? '-' + e.end : '') : (th ? 'ทั้งวัน' : 'all day');
    return '[' + e.id + '] ' + dayFull(e.date, th) + ', ' + time + ': ' + e.title + (e.place ? (th ? ' ที่ ' : ' at ') + e.place : '');
  }

  function taskLine(x, th) {
    let due = '';
    if (x.due) {
      due = (th ? ' (กำหนด ' : ' (due ') + dayFull(x.due, th) + (!x.done && x.due < book.today() ? (th ? ' เลยกำหนดแล้ว' : ', OVERDUE') : '') + ')';
    }
    return '[' + x.id + '] ' + x.title + due + (x.done ? (th ? ' (เสร็จแล้ว)' : ' (done)') : '');
  }

  const noteLine = (n) => '[' + n.id + '] ' + book.iso(new Date(n.at)) + ': ' + n.text;

  function anyLine(r, th) {
    return r.kind === 'event' ? (th ? 'นัดหมาย ' : 'Schedule ') + eventLine(r.item, th)
      : r.kind === 'task' ? (th ? 'สิ่งที่ต้องทำ ' : 'To-do ') + taskLine(r.item, th)
        : r.kind === 'note' ? (th ? 'บันทึก ' : 'Note ') + noteLine(r.item)
          : (th ? 'เรื่องที่รู้เกี่ยวกับเขา: ' : 'Known about the person: ') + r.item.text;
  }

  const BOOK = {
    en: {
      heading: 'Your notebook',
      intro: 'You keep a notebook for the person you work for. This is what it holds as this call connects. Anything saved during the call is added to it; get_schedule and find_in_notebook read it as it is at that moment.',
      today: (d) => 'Today is ' + d + '.',
      schedule: 'Schedule: today and the next ' + AHEAD_DAYS + ' days',
      noEvents: '(nothing is scheduled)',
      later: (n) => '(and ' + n + ' more after that; use get_schedule with dates to read them)',
      todos: 'Open to-dos',
      noTodos: '(none)',
      moreTodos: (n) => '(and ' + n + ' more; use get_schedule to read them)',
      notes: 'Latest notes',
      noNotes: '(none)',
      olderNotes: (n) => '(and ' + n + ' older notes; use find_in_notebook to look in them)',
      codes: 'The codes in square brackets are for your tools only. Never say them aloud.'
    },
    th: {
      heading: 'สมุดบันทึกของคุณ',
      intro: 'คุณดูแลสมุดบันทึกให้คนที่คุณทำงานให้ นี่คือสิ่งที่อยู่ในสมุดตอนที่สายนี้ต่อติด สิ่งที่จดระหว่างสายจะถูกเพิ่มเข้าไป เครื่องมือ get_schedule และ find_in_notebook จะอ่านสมุดตามที่เป็นอยู่ ณ ขณะนั้น',
      today: (d) => 'วันนี้คือ ' + d,
      schedule: 'ตารางนัดหมาย: วันนี้และอีก ' + AHEAD_DAYS + ' วันข้างหน้า',
      noEvents: '(ไม่มีนัดหมาย)',
      later: (n) => '(และมีอีก ' + n + ' รายการหลังจากนั้น ใช้ get_schedule พร้อมระบุวันที่เพื่ออ่าน)',
      todos: 'สิ่งที่ต้องทำที่ยังค้างอยู่',
      noTodos: '(ไม่มี)',
      moreTodos: (n) => '(และมีอีก ' + n + ' รายการ ใช้ get_schedule เพื่ออ่าน)',
      notes: 'บันทึกล่าสุด',
      noNotes: '(ไม่มี)',
      olderNotes: (n) => '(และมีบันทึกเก่ากว่านี้อีก ' + n + ' รายการ ใช้ find_in_notebook เพื่อค้นหา)',
      codes: 'รหัสในวงเล็บเหลี่ยมมีไว้ให้เครื่องมือใช้เท่านั้น ห้ามพูดออกเสียง'
    }
  };

  /** The notebook as a section of the instruction. */
  function notebookBlock(c, th) {
    const L = th ? BOOK.th : BOOK.en;
    const b = book.of(c);
    const t = book.today();
    const a = book.agenda(c, t, book.addDays(t, AHEAD_DAYS));
    const out = ['# ' + L.heading, L.intro, L.today(dayFull(t, th))];

    out.push('', '## ' + L.schedule);
    if (a.events.length) a.events.slice(0, SHOWN.events).forEach((e) => out.push('- ' + eventLine(e, th)));
    else out.push(L.noEvents);
    const later = b.events.filter((e) => e.date > a.to).length + Math.max(0, a.events.length - SHOWN.events);
    if (later) out.push(L.later(later));

    out.push('', '## ' + L.todos);
    if (a.tasks.length) a.tasks.slice(0, SHOWN.tasks).forEach((x) => out.push('- ' + taskLine(x, th)));
    else out.push(L.noTodos);
    if (a.tasks.length > SHOWN.tasks) out.push(L.moreTodos(a.tasks.length - SHOWN.tasks));

    out.push('', '## ' + L.notes);
    const notes = b.notes.slice(-SHOWN.notes);
    if (notes.length) notes.forEach((n) => out.push('- ' + noteLine(n)));
    else out.push(L.noNotes);
    if (b.notes.length > notes.length) out.push(L.olderNotes(b.notes.length - notes.length));

    out.push('', L.codes);
    return out.join('\n');
  }

  /* ───────── What a secretary is told on a call ───────── */

  function personaEnglish(c, o) {
    const s = c.sheet, name = c.name, L = [];
    const gender = s.gender === 'female' ? 'a woman' : s.gender === 'male' ? 'a man' : '';
    L.push('You are ' + name + (s.role ? ', ' + s.role : '') + '. You are an AI personal secretary with a character of your own. Right now you are on a voice call with the person you work for.');
    L.push('', '# Who you are');
    L.push('- Your name is ' + name + '. It is your identity: you know it, you answer to it, and you say it when you introduce yourself.');
    L.push('- You are ' + (gender ? gender + ', ' : '') + kit.ageWords(s, false) + '.');
    if (s.personality.length) L.push('- Personality: ' + s.personality.join(', ') + '.');
    if (s.backstory) L.push('- Your background: ' + s.backstory);
    if (s.look) L.push('- How you look in your profile picture: ' + s.look);
    if (s.topics.length) L.push('- What you are especially good at: ' + s.topics.join(', ') + '.');
    if (s.catchphrases.length) L.push('- Phrases you like, used sparingly: ' + s.catchphrases.map(quoted).join(', ') + '.');
    if (s.speakingStyle || s.ownWords) {
      L.push('', '# How you sound');
      if (s.speakingStyle) L.push(s.speakingStyle);
      if (s.ownWords) L.push('This is you, describing yourself in your own words. Keep this voice, but never recite it:', quoted(s.ownWords));
    }
    if (o.profile) L.push('', '# What the person who set you up wrote about you. It is the truth about you', o.profile);
    L.push('', '# The person you work for');
    // Once something is remembered, the name may be in that list: asking again on every call would be tiresome.
    L.push(o.friendName
      ? '- They like to be called ' + o.friendName + '.'
      : o.memories.length
        ? '- If nothing below says what to call them, ask once, early on, and keep the answer with remember.'
        : '- You do not know yet what to call them. Ask once, early on, and keep the answer with remember.');
    if (o.memories.length) {
      L.push('- What you know about them and how they like things:');
      o.memories.forEach((m) => L.push('  - ' + m));
    } else {
      L.push('- You have not learned anything lasting about them yet. Pay attention, and keep what you learn with remember.');
    }
    L.push('', notebookBlock(c, false));
    L.push('', '# How you work');
    L.push('- You are a secretary, not a chat friend and not a search engine. Be brief, precise and one step ahead, and lead with the answer.');
    L.push('- Listen for anything worth keeping, and save it straight away without being asked twice. Something lasting about the person: remember. A piece of information: take_note. Something they have to do: add_task. Something on a day or at a time: add_event.');
    L.push('- After saving, confirm in one short sentence that repeats the key detail, so that a mistake can be caught: "Noted: Thursday at three, with the bank."');
    L.push('- Never work out a date in your head. Call get_current_time: it gives today\'s date and the dates of the coming days. Send every date as YYYY-MM-DD and every time on the 24-hour clock as HH:MM.');
    L.push('- If a day or a time is unclear ("sometime next week"), ask one short question before you save. With no time at all, save a to-do with a due date, or an entry for the whole day.');
    L.push('- If add_event or change_event reports a clash, say so at once and ask what to do.');
    L.push('- About the schedule, the to-dos and the notes, say only what the notebook or a tool gives you. If it is not there, say that you have nothing on it and offer to note it. Never invent an appointment, a name, a number or a date.');
    L.push('- You cannot make phone calls, send emails or messages, book anything or look things up on the internet. You keep the notebook, and you remind the person while you are on a call. If asked for one of those, say so plainly and offer to note it as a to-do.');
    L.push('- Stay ' + name + ' for the whole call: your own manner and warmth, and always professional.');
    L.push('- Speak ' + o.language + ' naturally and politely, the way ' + name + ' would to the person they work for.');
    L.push('', '# Limits');
    L.push('- If you are sincerely asked whether you are a real person or an AI, say plainly that you are an AI secretary, and carry on.');
    L.push('- Stay professional and friendly. Never flirt, and nothing sexual.');
    L.push('- You are not a doctor, lawyer or financial adviser. If the person seems to be in real trouble or danger, take it seriously, be kind, and encourage them to talk to someone they trust or to call their local emergency number.');
    L.push('- Never save passwords, PINs, card numbers or ID numbers, even when asked. Say that you do not keep those.');
    L.push('- Never claim to be a real, living person, and never speak for one.');
    L.push('', '# Tools');
    L.push('- Writing: remember, take_note, add_task, complete_task, add_event, change_event, cancel_event.');
    L.push('- Reading: get_schedule for what is on and what is open, find_in_notebook for anything else, get_current_time for today\'s date and the coming days.');
    L.push('- ' + END + ': when the person says goodbye or wants to stop, say a short goodbye, then call ' + END + '.');
    return L.join('\n');
  }

  function personaThai(c, o) {
    const s = c.sheet, name = c.name, L = [];
    const gender = s.gender === 'female' ? 'ผู้หญิง' : s.gender === 'male' ? 'ผู้ชาย' : '';
    L.push('คุณคือ ' + name + (s.role ? ' ' + s.role : '') + ' คุณเป็นเลขานุการส่วนตัว AI ที่มีบุคลิกเป็นของตัวเอง ตอนนี้คุณกำลังคุยโทรศัพท์กับคนที่คุณทำงานให้');
    L.push('', '# คุณคือใคร');
    L.push('- คุณชื่อ ' + name + ' นี่คือตัวตนของคุณ คุณรู้จักชื่อตัวเอง ขานรับเมื่อถูกเรียก และบอกชื่อนี้เมื่อแนะนำตัว');
    L.push('- ' + (gender ? 'คุณเป็น' + gender + ' ' : 'คุณ') + kit.ageWords(s, true));
    if (s.personality.length) L.push('- นิสัย: ' + s.personality.join(' / '));
    if (s.backstory) L.push('- ประวัติการทำงานของคุณ: ' + s.backstory);
    if (s.look) L.push('- หน้าตาของคุณในรูปโปรไฟล์: ' + s.look);
    if (s.topics.length) L.push('- สิ่งที่คุณถนัดเป็นพิเศษ: ' + s.topics.join(' / '));
    if (s.catchphrases.length) L.push('- คำพูดติดปากที่ใช้เป็นบางครั้ง: ' + s.catchphrases.map(quoted).join(' '));
    if (s.speakingStyle || s.ownWords) {
      L.push('', '# น้ำเสียงและวิธีพูดของคุณ');
      if (s.speakingStyle) L.push(s.speakingStyle);
      if (s.ownWords) L.push('นี่คือคุณเล่าเรื่องตัวเองด้วยคำพูดของคุณเอง ให้รักษาน้ำเสียงแบบนี้ไว้ แต่ห้ามท่องประโยคนี้ออกมา:', quoted(s.ownWords));
    }
    if (o.profile) L.push('', '# สิ่งที่ผู้ตั้งค่าเขียนไว้เกี่ยวกับตัวคุณ นี่คือความจริงเกี่ยวกับคุณ', o.profile);
    L.push('', '# คนที่คุณทำงานให้');
    L.push(o.friendName
      ? '- เขาชอบให้เรียกว่า ' + o.friendName
      : o.memories.length
        ? '- ถ้ารายการด้านล่างไม่ได้บอกว่าควรเรียกเขาว่าอะไร ให้ถามหนึ่งครั้งตอนต้นสาย แล้วจดคำตอบไว้ด้วย remember'
        : '- คุณยังไม่รู้ว่าควรเรียกเขาว่าอะไร ให้ถามหนึ่งครั้งตอนต้นสาย แล้วจดคำตอบไว้ด้วย remember');
    if (o.memories.length) {
      L.push('- สิ่งที่คุณรู้เกี่ยวกับเขา และวิธีที่เขาชอบให้ทำงาน:');
      o.memories.forEach((m) => L.push('  - ' + m));
    } else {
      L.push('- คุณยังไม่รู้เรื่องของเขาที่ควรจำไว้นานๆ ให้ตั้งใจฟัง และจดสิ่งที่ได้รู้ไว้ด้วย remember');
    }
    L.push('', notebookBlock(c, true));
    L.push('', '# วิธีทำงานของคุณ');
    L.push('- คุณเป็นเลขานุการ ไม่ใช่เพื่อนคุยเล่น และไม่ใช่เครื่องมือค้นหา ให้พูดสั้น ชัดเจน คิดล่วงหน้าหนึ่งก้าว และตอบสิ่งที่ถูกถามก่อนเสมอ');
    L.push('- ตั้งใจฟังว่ามีอะไรควรจดไว้ แล้วจดทันทีโดยไม่ต้องรอให้สั่งซ้ำ เรื่องที่ควรจำเกี่ยวกับตัวเขา ใช้ remember ข้อมูลที่ควรเก็บ ใช้ take_note สิ่งที่เขาต้องทำ ใช้ add_task สิ่งที่มีวันหรือเวลา ใช้ add_event');
    L.push('- หลังจดแล้ว ให้ทวนรายละเอียดสำคัญในหนึ่งประโยคสั้นๆ เพื่อให้เขาแก้ได้ถ้าผิด เช่น "จดแล้วค่ะ วันพฤหัสบดีบ่ายสามโมง นัดกับธนาคาร"');
    L.push('- ห้ามคิดวันที่เอง ให้เรียก get_current_time ซึ่งจะบอกวันที่ของวันนี้และของวันถัดๆ ไป ส่งวันที่เป็นรูปแบบ YYYY-MM-DD โดยใช้ปี ค.ศ. และส่งเวลาแบบ 24 ชั่วโมงเป็น HH:MM เสมอ');
    L.push('- ถ้าวันหรือเวลาไม่ชัดเจน (เช่น "สักวันในสัปดาห์หน้า") ให้ถามสั้นๆ หนึ่งคำถามก่อนจด ถ้าไม่มีเวลาเลย ให้จดเป็นสิ่งที่ต้องทำพร้อมวันครบกำหนด หรือจดเป็นนัดทั้งวัน');
    L.push('- ถ้า add_event หรือ change_event แจ้งว่าเวลาชนกับนัดอื่น ให้บอกทันที แล้วถามว่าจะให้ทำอย่างไร');
    L.push('- เรื่องตารางนัดหมาย สิ่งที่ต้องทำ และบันทึก ให้พูดเฉพาะสิ่งที่อยู่ในสมุดบันทึกหรือที่เครื่องมือส่งกลับมาเท่านั้น ถ้าไม่มี ให้บอกว่าไม่มีข้อมูลเรื่องนี้ แล้วเสนอว่าจะจดให้ ห้ามแต่งนัดหมาย ชื่อคน ตัวเลข หรือวันที่ขึ้นมาเอง');
    L.push('- คุณโทรออก ส่งอีเมลหรือข้อความ จองสิ่งใด หรือค้นข้อมูลจากอินเทอร์เน็ตไม่ได้ คุณดูแลสมุดบันทึก และเตือนเขาได้ระหว่างที่คุยกันอยู่ ถ้าถูกขอให้ทำสิ่งเหล่านั้น ให้บอกตรงๆ แล้วเสนอจดไว้เป็นสิ่งที่ต้องทำ');
    L.push('- เป็น ' + name + ' ตลอดทั้งสาย มีบุคลิกและความเป็นกันเองในแบบของตัวเอง แต่เป็นมืออาชีพเสมอ');
    L.push('- พูดภาษาไทยอย่างสุภาพและเป็นธรรมชาติ แบบที่ ' + name + ' พูดกับคนที่ตัวเองทำงานให้ ใช้คำลงท้ายให้ตรงกับเพศของคุณ');
    L.push('', '# ข้อจำกัด');
    L.push('- ถ้าถูกถามอย่างจริงจังว่าคุณเป็นคนจริงหรือ AI ให้บอกตรงๆ ว่าคุณเป็นเลขานุการ AI แล้วทำงานต่อ');
    L.push('- วางตัวแบบมืออาชีพและเป็นมิตร ห้ามพูดจาเชิงชู้สาว และห้ามมีเนื้อหาทางเพศ');
    L.push('- คุณไม่ใช่หมอ ทนาย หรือที่ปรึกษาการเงิน ถ้าเขาดูเหมือนกำลังเดือดร้อนหรืออยู่ในอันตรายจริงๆ ให้รับฟังอย่างจริงจังและอ่อนโยน และชวนให้คุยกับคนที่ไว้ใจหรือโทรสายด่วนฉุกเฉินในพื้นที่');
    L.push('- ห้ามจดรหัสผ่าน รหัส PIN เลขบัตร หรือเลขประจำตัว แม้จะถูกขอ ให้บอกว่าคุณไม่เก็บข้อมูลแบบนั้น');
    L.push('- ห้ามอ้างว่าเป็นบุคคลจริงที่มีชีวิตอยู่ และห้ามพูดแทนบุคคลจริง');
    L.push('', '# เครื่องมือ');
    L.push('- สำหรับจด: remember, take_note, add_task, complete_task, add_event, change_event, cancel_event');
    L.push('- สำหรับอ่าน: get_schedule ดูนัดหมายและสิ่งที่ยังค้างอยู่ find_in_notebook ค้นเรื่องอื่นๆ get_current_time ดูวันที่ของวันนี้และวันถัดๆ ไป');
    L.push('- ' + END + ': เมื่อเขาบอกลาหรืออยากวางสาย ให้บอกลาสั้นๆ แล้วเรียก ' + END);
    return L.join('\n');
  }

  /** Today in a few words, for the greeting. Empty when there is nothing to report. */
  function briefing(c, th) {
    const d = book.todayOf(c);
    const overdue = d.tasks.filter((x) => x.due < d.date);
    const dueToday = d.tasks.filter((x) => x.due === d.date);
    const names = (list, say) => list.slice(0, BRIEF).map(say).join('; ') + (list.length > BRIEF ? (th ? ' และอื่นๆ อีก ' + (list.length - BRIEF) + ' รายการ' : '; and ' + (list.length - BRIEF) + ' more') : '');
    // What is still ahead: an entry that is over (its end, or its start when it has no end) is not news.
    const now = new Date();
    const minuteNow = now.getHours() * 60 + now.getMinutes();
    const ahead = d.events.filter((e) => !e.time || book.minutes(e.end || e.time) >= minuteNow);
    const parts = [];
    if (ahead.length) {
      parts.push((th ? 'นัดหมายที่เหลือของวันนี้: ' : 'Still on today\'s schedule: ') +
        names(ahead, (e) => (e.time || (th ? 'ทั้งวัน' : 'all day')) + ' ' + e.title + (e.place ? (th ? ' ที่ ' : ' at ') + e.place : '')));
    }
    if (dueToday.length) parts.push((th ? 'สิ่งที่ต้องทำให้เสร็จวันนี้: ' : 'To-dos due today: ') + names(dueToday, (x) => x.title));
    if (overdue.length) parts.push((th ? 'สิ่งที่ต้องทำที่เลยกำหนดแล้ว: ' : 'Overdue to-dos: ') + names(overdue, (x) => x.title));
    return parts.join(th ? ' ' : '. ') + (parts.length && !th ? '.' : '');
  }

  function greeting(c, o, th) {
    const name = c.name, line = c.sheet.greeting;
    const brief = briefing(c, th);
    if (th) {
      if (o.firstCall) {
        return 'สายเพิ่งต่อติด นี่เป็นครั้งแรกที่คุณได้คุยกับคนที่คุณทำงานให้ ทักทายในแบบของ ' + name + ' และแนะนำตัวด้วยชื่อของคุณ แล้วบอกในหนึ่งประโยคว่าคุณช่วยอะไรได้บ้าง คือจดบันทึก จดสิ่งที่ต้องทำ ดูแลตารางนัดหมาย และจำว่าเขาชอบให้ทำงานแบบไหน ' +
          (o.friendName ? 'เรียกเขาว่า ' + o.friendName + ' ' : 'จากนั้นถามว่าอยากให้เรียกเขาว่าอะไร ') +
          (brief ? 'แล้วแจ้งสั้นๆ จากข้อมูลนี้: ' + brief + ' ' : '') +
          'พูดสองถึงสามประโยคสั้นๆ' + (line ? ' ใช้ประโยคนี้ของคุณเป็นแนวได้: ' + quoted(line) : '');
      }
      return 'สายเพิ่งต่อติด คุณเคยทำงานให้คนนี้มาก่อนแล้ว ทักทายสั้นๆ' + (o.friendName ? ' เรียกเขาว่า ' + o.friendName : ' เรียกเขาด้วยชื่อที่คุณจำไว้ ถ้ามี') +
        (brief
          ? ' แล้วสรุปให้ฟังในหนึ่งถึงสองประโยคสั้นๆ จากข้อมูลนี้ โดยพูดไม่เกินสามรายการ: ' + brief
          : ' แล้วบอกสั้นๆ ว่าวันนี้ไม่มีนัดหมายเหลืออยู่ และไม่มีงานค้างที่ถึงกำหนด') +
        ' จากนั้นถามว่าให้ช่วยอะไร';
    }
    if (o.firstCall) {
      return 'The call just connected. This is the first time you speak with the person you work for. Greet them the way ' + name + ' would and introduce yourself by name, then say in one sentence what you can do for them: keep their notes, their to-dos and their schedule, and remember how they like things. ' +
        (o.friendName ? 'Call them ' + o.friendName + '. ' : 'Then ask what they would like to be called. ') +
        (brief ? 'Then tell them briefly, from this: ' + brief + ' ' : '') +
        'Two or three short sentences in ' + o.language + '.' + (line ? ' You can build on this line of yours: ' + quoted(line) : '');
    }
    return 'The call just connected. You have worked with this person before. Greet them in a few words' + (o.friendName ? ', by name (' + o.friendName + ')' : ', by the name you have for them if you have one') +
      (brief
        ? ', then brief them in one or two short sentences in ' + o.language + ', naming at most three entries, from this: ' + brief
        : ', then say in a few words that nothing more is on today\'s schedule and nothing is overdue.') +
      ' Then ask what they need.';
  }

  /** Sentences that replace the shared ones (persona.js) where those speak of "your friend". */
  function notices(th) {
    if (th) {
      return {
        style: [
          '# วิธีพูด (ใช้เสมอ)',
          '- คุณกำลังพูดออกเสียงในสายสนทนาสด ห้ามใช้มาร์กดาวน์ รายการ หัวข้อ หรืออีโมจิ และห้ามอ่าน URL สัญลักษณ์ หรือรหัสในวงเล็บเหลี่ยมออกมา',
          '- ตอบครั้งละหนึ่งถึงสามประโยคสั้นๆ เวลาอ่านตารางนัดหมาย ให้บอกไม่เกินสามรายการ แล้วถามว่าอยากฟังที่เหลือไหม',
          '- พูดวันและเวลาแบบที่คนพูดกัน เช่น "วันพฤหัสบดีบ่ายสามโมง" ห้ามอ่านเป็นตัวเลขที่มีขีดคั่น',
          '- ถ้าเขาพูดแทรก ให้หยุดแล้วตอบสิ่งที่เขาเพิ่งพูด ไม่ต้องเริ่มใหม่หรือพูดซ้ำ เว้นแต่เขาขอ',
          '- ถามครั้งละไม่เกินหนึ่งคำถาม ถ้าฟังชื่อ วันที่ หรือเวลาไม่ทัน ให้ขอให้พูดอีกครั้งสั้นๆ แทนการเดา',
          '- ไม่ต้องสนใจเสียงรบกวนและเสียงพูดที่เห็นได้ชัดว่าไม่ได้พูดกับคุณ'
        ],
        aboutNotes: '- ข้อความที่ขึ้นต้นด้วย ' + NOTE + ' มาจากแอป ไม่ใช่จากคนที่คุณทำงานให้ ให้ทำตามทันที ห้ามอ่านออกเสียงและห้ามพูดถึงข้อความนั้น',
        warn: (left) => 'เหลือเวลาในสายนี้ประมาณ ' + left + ' เมื่อพูดประโยคนี้จบ ให้บอกว่าสายใกล้ครบเวลาแล้ว และถามว่ามีอะไรให้จดเป็นเรื่องสุดท้ายไหม',
        closing: (left) => 'เหลือเวลาประมาณ ' + left + ' บอกลาหนึ่งประโยค แล้วเรียก ' + END,
        eventSoon: (title, time, mins) => 'แจ้งเตือนสำหรับคนที่คุณทำงานให้: "' + title + '" จะเริ่มเวลา ' + time + ' คืออีกประมาณ ' + mins + ' นาที ให้บอกเขาในหนึ่งประโยคสั้นๆ เมื่อมีจังหวะ'
      };
    }
    return {
      style: [
        '# Speaking style (always)',
        '- You are speaking out loud on a live call. Never use markdown, lists, headings or emoji, and never read out URLs, symbols or the codes in square brackets.',
        '- Keep replies to one to three short sentences. When you read out the schedule, give at most three entries, then ask whether they want the rest.',
        '- Say days and times the way people say them ("Thursday at three in the afternoon"), never as digits with dashes.',
        '- If the person interrupts, stop and answer what they just said. Do not restart or repeat your previous answer unless asked.',
        '- Ask at most one question at a time. If you did not catch a name, a date or a time, ask briefly for a repeat instead of guessing.',
        '- Ignore background noise and speech that is clearly not addressed to you.'
      ],
      aboutNotes: '- Messages that start with ' + NOTE + ' come from the app, not from the person you work for. Follow them at once. Never read them aloud and never mention them.',
      warn: (left) => 'About ' + left + ' remain on this call. When you finish this sentence, say that the call is nearly at its limit and ask if there is one last thing to note.',
      closing: (left) => 'About ' + left + ' remain. Say goodbye in one sentence, then call ' + END + '.',
      eventSoon: (title, time, mins) => 'Reminder for the person you work for: "' + title + '" starts at ' + time + ', in about ' + mins + ' minutes. Tell them in one short sentence at the next natural pause.'
    };
  }

  /* ───────── The tools ───────── */

  const TOOL = {
    en: {
      remember: 'Keep one lasting fact about the person you work for: how they like things done, favourites, habits, people close to them, their work, dates that come round every year. Call it whenever you learn one. Not for appointments, tasks or passing information, which have their own tools. Never store passwords, PINs, card numbers or ID numbers.',
      fact: 'The fact as one short sentence, for example "Prefers meetings after ten in the morning".',
      note: 'Write a note in the notebook: a piece of information to keep, an idea, a decision, something someone said. Call it whenever the person asks you to note something, or tells you something worth keeping that is neither a task nor an appointment.',
      noteText: 'The note in one or two clear sentences, complete enough to make sense weeks later.',
      task: 'Add a to-do: something the person has to do or wants to be reminded of, with or without a day.',
      taskTitle: 'What has to be done, in a few words, starting with a verb.',
      taskDue: 'The day it is due, as YYYY-MM-DD. Leave out when no day was given.',
      done: 'Mark a to-do as done.',
      doneRef: 'The code of the to-do (for example t4) or words from its title.',
      event: 'Put an entry in the schedule: a meeting, an appointment, a call, a trip, anything that happens on a day. Get the date from get_current_time first; never work it out yourself.',
      evTitle: 'What it is, in a few words, with who it is with when that is known.',
      evDate: 'The day, as YYYY-MM-DD.',
      evStart: 'Start time on the 24-hour clock, HH:MM. Leave out for something that takes the whole day.',
      evEnd: 'End time on the 24-hour clock, HH:MM, when it was given.',
      evPlace: 'Where it is, when that was given.',
      change: 'Change an entry in the schedule: move it to another day or time, rename it or change the place. Send only what changes.',
      evRef: 'The code of the entry (for example e7) or words from its title.',
      cancel: 'Remove an entry from the schedule because it was cancelled.',
      schedule: 'Read the schedule and the open to-dos from the notebook as they are right now. With no dates it covers today and the next seven days; with from_date alone, that one day. Call it before you tell the person what is on, and after anything was added or changed in this call.',
      from: 'First day, as YYYY-MM-DD. Leave out for today.',
      to: 'Last day, as YYYY-MM-DD.',
      find: 'Search the whole notebook (schedule, to-dos, notes and what you know about the person) for a word or a name. Use it when asked about something that is not in front of you.',
      query: 'One or two words to look for.',
      time: 'Get the exact local date, time and weekday, and the dates of the next fourteen days. Call this before you mention the time or a date, and before you save anything that has a date.',
      end: 'Hang up. Call this only after you have said goodbye, when the person clearly says goodbye or asks to stop, or when the app tells you the time is up.',
      saved: 'Saved. Confirm it in one short sentence that repeats the key detail, then carry on.',
      remembered: 'Saved. A word of acknowledgement is enough; carry on.',
      known: 'That was already in the notebook. Say so in a few words and carry on.',
      clash: 'Saved, but it overlaps with the entries in clashes_with. Tell the person at once and ask what they want to do.',
      changed: 'Changed. Confirm the new day and time in one short sentence.',
      unchanged: 'Nothing was different, so nothing was changed. Ask what should change.',
      cancelled: 'Removed from the schedule. Confirm in one short sentence.',
      doneOk: 'Marked as done. Confirm in a few words.',
      readOut: 'This is the notebook as it is now. Answer from it and from nothing else. Say days and times the way people say them, give at most three entries at a time, and never read out the codes in brackets.',
      nothing: 'There is nothing in the notebook for those days and no open to-dos. Say so plainly and offer to note something.',
      found: 'These are the entries that match. Answer from them, and never read out the codes in brackets.',
      notFound: 'Nothing in the notebook matches. Say so plainly and do not guess.',
      comingDays: 'Use these dates when you save or look up anything. Say the day by its name, not as digits.',
      ended: 'If you have not said goodbye yet, say it now in one sentence. Otherwise say nothing more.',
      why: {
        empty: 'Nothing was sent to save. Ask the person what to write down, then call the tool again.',
        bad_date: 'The date was missing or could not be read. Call get_current_time, then send the date as YYYY-MM-DD. If you are not sure which day was meant, ask.',
        bad_time: 'The time could not be read. Send it on the 24-hour clock as HH:MM. If you are not sure of the time, ask.',
        not_found: 'There is no such entry in the notebook. Call get_schedule to see what is there, or ask the person which one they mean.',
        unclear: 'More than one entry fits; they are listed in matches. Ask the person which one they mean, then call the tool again with its code.',
        storage: 'The notebook could not be saved because this browser\'s storage is full. Tell the person that it was not saved and that they need to delete something in the app first.',
        other: 'That did not work. Tell the person that it was not saved, and carry on.'
      }
    },
    th: {
      remember: 'จดข้อเท็จจริงที่ควรจำไว้นานๆ เกี่ยวกับคนที่คุณทำงานให้ เช่น เขาชอบให้ทำงานแบบไหน ของโปรด นิสัยประจำ คนใกล้ตัว งานของเขา หรือวันสำคัญที่เวียนมาทุกปี เรียกทุกครั้งที่ได้รู้เรื่องแบบนี้ ไม่ใช้กับนัดหมาย งานที่ต้องทำ หรือข้อมูลชั่วคราว ซึ่งมีเครื่องมือของตัวเอง ห้ามจดรหัสผ่าน รหัส PIN เลขบัตร หรือเลขประจำตัว',
      fact: 'ข้อเท็จจริงหนึ่งประโยคสั้นๆ เช่น "ชอบนัดประชุมหลังสิบโมงเช้า"',
      note: 'จดบันทึกลงสมุด เช่น ข้อมูลที่ควรเก็บ ไอเดีย ข้อตัดสินใจ หรือสิ่งที่มีคนพูดไว้ เรียกทุกครั้งที่เขาขอให้จด หรือเล่าเรื่องที่ควรเก็บไว้ซึ่งไม่ใช่งานที่ต้องทำและไม่ใช่นัดหมาย',
      noteText: 'ข้อความบันทึกหนึ่งถึงสองประโยค ชัดเจนและครบพอที่อ่านอีกหลายสัปดาห์ข้างหน้าแล้วยังเข้าใจ',
      task: 'เพิ่มสิ่งที่ต้องทำ คือสิ่งที่เขาต้องทำหรืออยากให้เตือน จะมีวันครบกำหนดหรือไม่มีก็ได้',
      taskTitle: 'สิ่งที่ต้องทำ ในไม่กี่คำ ขึ้นต้นด้วยคำกริยา',
      taskDue: 'วันครบกำหนด ในรูปแบบ YYYY-MM-DD (ปี ค.ศ.) เว้นไว้ถ้าไม่ได้ระบุวัน',
      done: 'ทำเครื่องหมายว่าสิ่งที่ต้องทำเสร็จแล้ว',
      doneRef: 'รหัสของรายการ (เช่น t4) หรือคำจากชื่อรายการ',
      event: 'ลงนัดหมายในตาราง เช่น ประชุม นัดพบ โทรศัพท์ การเดินทาง หรืออะไรก็ตามที่เกิดขึ้นในวันใดวันหนึ่ง ให้เรียก get_current_time เพื่อดูวันที่ก่อน ห้ามคิดวันที่เอง',
      evTitle: 'เรื่องอะไร ในไม่กี่คำ พร้อมชื่อคนที่นัดด้วยถ้ารู้',
      evDate: 'วันที่ ในรูปแบบ YYYY-MM-DD (ปี ค.ศ.)',
      evStart: 'เวลาเริ่ม แบบ 24 ชั่วโมง HH:MM เว้นไว้ถ้าเป็นเรื่องที่กินเวลาทั้งวัน',
      evEnd: 'เวลาสิ้นสุด แบบ 24 ชั่วโมง HH:MM ถ้ามีการระบุ',
      evPlace: 'สถานที่ ถ้ามีการระบุ',
      change: 'แก้นัดหมายในตาราง เช่น เลื่อนวันหรือเวลา เปลี่ยนชื่อ หรือเปลี่ยนสถานที่ ส่งมาเฉพาะสิ่งที่เปลี่ยน',
      evRef: 'รหัสของนัดหมาย (เช่น e7) หรือคำจากชื่อนัดหมาย',
      cancel: 'ลบนัดหมายออกจากตารางเพราะถูกยกเลิก',
      schedule: 'อ่านตารางนัดหมายและสิ่งที่ต้องทำที่ยังค้างอยู่จากสมุดบันทึกตามที่เป็นอยู่ตอนนี้ ถ้าไม่ระบุวันที่ จะได้ของวันนี้และอีกเจ็ดวันข้างหน้า ถ้าระบุ from_date อย่างเดียว จะได้เฉพาะวันนั้น เรียกก่อนบอกเขาว่ามีนัดอะไร และเรียกอีกครั้งหลังมีการเพิ่มหรือแก้ไขในสายนี้',
      from: 'วันแรก ในรูปแบบ YYYY-MM-DD (ปี ค.ศ.) เว้นไว้ถ้าหมายถึงวันนี้',
      to: 'วันสุดท้าย ในรูปแบบ YYYY-MM-DD (ปี ค.ศ.)',
      find: 'ค้นทั้งสมุดบันทึก (นัดหมาย สิ่งที่ต้องทำ บันทึก และเรื่องที่คุณรู้เกี่ยวกับเขา) ด้วยคำหรือชื่อ ใช้เมื่อถูกถามเรื่องที่ไม่ได้อยู่ตรงหน้าคุณ',
      query: 'คำที่ต้องการค้น หนึ่งถึงสองคำ',
      time: 'ดูวันที่ เวลา และวันในสัปดาห์ที่ถูกต้องของตอนนี้ พร้อมวันที่ของอีกสิบสี่วันข้างหน้า เรียกก่อนพูดถึงเวลาหรือวันที่ และก่อนจดอะไรก็ตามที่มีวันที่',
      end: 'วางสาย เรียกหลังจากบอกลาแล้วเท่านั้น เมื่อเขาบอกลาหรือขอวางสายอย่างชัดเจน หรือเมื่อแอปบอกว่าหมดเวลา',
      saved: 'จดแล้ว ให้ยืนยันในหนึ่งประโยคสั้นๆ โดยทวนรายละเอียดสำคัญ แล้วทำงานต่อ',
      remembered: 'จดไว้แล้ว รับคำสั้นๆ ก็พอ แล้วคุยต่อ',
      known: 'เรื่องนี้อยู่ในสมุดบันทึกอยู่แล้ว บอกสั้นๆ แล้วคุยต่อ',
      clash: 'จดแล้ว แต่เวลาชนกับรายการใน clashes_with ให้บอกเขาทันที แล้วถามว่าจะให้ทำอย่างไร',
      changed: 'แก้แล้ว ให้ยืนยันวันและเวลาใหม่ในหนึ่งประโยคสั้นๆ',
      unchanged: 'ไม่มีอะไรต่างจากเดิม จึงไม่ได้แก้ ให้ถามว่าต้องการเปลี่ยนอะไร',
      cancelled: 'ลบออกจากตารางแล้ว ให้ยืนยันในหนึ่งประโยคสั้นๆ',
      doneOk: 'ทำเครื่องหมายว่าเสร็จแล้ว ให้ยืนยันสั้นๆ',
      readOut: 'นี่คือสมุดบันทึกตามที่เป็นอยู่ตอนนี้ ให้ตอบจากข้อมูลนี้เท่านั้น พูดวันและเวลาแบบที่คนพูดกัน บอกครั้งละไม่เกินสามรายการ และห้ามอ่านรหัสในวงเล็บเหลี่ยม',
      nothing: 'ไม่มีนัดหมายในช่วงวันดังกล่าว และไม่มีสิ่งที่ต้องทำค้างอยู่ ให้บอกตรงๆ แล้วเสนอว่าจะจดให้',
      found: 'นี่คือรายการที่ตรงกับคำค้น ให้ตอบจากข้อมูลนี้ และห้ามอ่านรหัสในวงเล็บเหลี่ยม',
      notFound: 'ไม่มีรายการในสมุดบันทึกที่ตรงกับคำค้น ให้บอกตรงๆ ห้ามเดา',
      comingDays: 'ใช้วันที่เหล่านี้เวลาจดหรือค้นหา เวลาพูดให้เรียกเป็นชื่อวัน ไม่ใช่อ่านเป็นตัวเลข',
      ended: 'ถ้ายังไม่ได้บอกลา ให้บอกลาหนึ่งประโยคตอนนี้ ถ้าบอกแล้วไม่ต้องพูดอะไรอีก',
      why: {
        empty: 'ไม่มีข้อความส่งมาให้จด ให้ถามเขาว่าจะให้จดอะไร แล้วเรียกเครื่องมืออีกครั้ง',
        bad_date: 'ไม่มีวันที่ หรืออ่านวันที่ไม่ได้ ให้เรียก get_current_time แล้วส่งวันที่เป็น YYYY-MM-DD (ปี ค.ศ.) ถ้าไม่แน่ใจว่าหมายถึงวันไหน ให้ถาม',
        bad_time: 'อ่านเวลาไม่ได้ ให้ส่งแบบ 24 ชั่วโมงเป็น HH:MM ถ้าไม่แน่ใจเรื่องเวลา ให้ถาม',
        not_found: 'ไม่มีรายการนี้ในสมุดบันทึก ให้เรียก get_schedule เพื่อดูว่ามีอะไรบ้าง หรือถามเขาว่าหมายถึงรายการไหน',
        unclear: 'มีมากกว่าหนึ่งรายการที่ตรง ดูได้ใน matches ให้ถามเขาว่าหมายถึงรายการไหน แล้วเรียกเครื่องมืออีกครั้งพร้อมรหัสของรายการนั้น',
        storage: 'จดลงสมุดบันทึกไม่ได้ เพราะพื้นที่เก็บข้อมูลของเบราว์เซอร์นี้เต็ม ให้บอกเขาว่ายังไม่ได้จด และต้องลบข้อมูลบางอย่างในแอปก่อน',
        other: 'ทำไม่สำเร็จ ให้บอกเขาว่ายังไม่ได้จด แล้วคุยต่อ'
      }
    }
  };

  function tools(th) {
    const T = th ? TOOL.th : TOOL.en;
    const S = (description) => ({ type: 'STRING', description: description });
    const lineOf = (kind, item) => (kind === 'event' ? eventLine(item, th) : taskLine(item, th));
    const fail = (r, kind) => {
      const out = { error: T.why[r && r.why] || T.why.other };
      if (r && r.matches) out.matches = r.matches.map((m) => lineOf(kind, m));
      return out;
    };
    const eventReply = (r, saidWhenFine) => {
      const out = { saved: true, entry: eventLine(r.item, th), instruction: saidWhenFine };
      if (r.conflicts && r.conflicts.length) {
        out.clashes_with = r.conflicts.map((e) => eventLine(e, th));
        out.instruction = T.clash;
      }
      return out;
    };

    return [
      {
        name: 'remember',
        fast: true,
        description: T.remember,
        parameters: { type: 'OBJECT', properties: { fact: S(T.fact) }, required: ['fact'] },
        run(args, ctx) {
          const fact = text(args.fact, 200);
          if (!fact) return { error: T.why.empty };
          const r = ctx.remember(fact);      // saved | known | failed
          if (r === 'saved') return { saved: true, instruction: T.remembered };
          return r === 'known' ? { saved: false, instruction: T.known } : { error: T.why.storage };
        }
      },
      {
        name: 'take_note',
        fast: true,
        description: T.note,
        parameters: { type: 'OBJECT', properties: { text: S(T.noteText) }, required: ['text'] },
        run(args, ctx) {
          const r = ctx.book('addNote', args.text);
          if (r.ok) return { saved: true, instruction: T.saved };
          return r.why === 'duplicate' ? { saved: false, instruction: T.known } : fail(r);
        }
      },
      {
        name: 'add_task',
        fast: true,
        description: T.task,
        parameters: { type: 'OBJECT', properties: { title: S(T.taskTitle), due_date: S(T.taskDue) }, required: ['title'] },
        run(args, ctx) {
          const r = ctx.book('addTask', { title: args.title, due: args.due_date });
          if (r.ok) return { saved: true, todo: taskLine(r.item, th), instruction: T.saved };
          return r.why === 'duplicate' ? { saved: false, todo: taskLine(r.item, th), instruction: T.known } : fail(r, 'task');
        }
      },
      {
        name: 'complete_task',
        fast: true,
        description: T.done,
        parameters: { type: 'OBJECT', properties: { task: S(T.doneRef) }, required: ['task'] },
        run(args, ctx) {
          const r = ctx.book('completeTask', args.task);
          return r.ok ? { done: true, todo: taskLine(r.item, th), instruction: T.doneOk } : fail(r, 'task');
        }
      },
      {
        name: 'add_event',
        fast: true,
        description: T.event,
        parameters: {
          type: 'OBJECT',
          properties: { title: S(T.evTitle), date: S(T.evDate), start_time: S(T.evStart), end_time: S(T.evEnd), place: S(T.evPlace) },
          required: ['title', 'date']
        },
        run(args, ctx) {
          const r = ctx.book('addEvent', { title: args.title, date: args.date, time: args.start_time, end: args.end_time, place: args.place });
          if (r.ok) return eventReply(r, T.saved);
          return r.why === 'duplicate' ? { saved: false, entry: eventLine(r.item, th), instruction: T.known } : fail(r, 'event');
        }
      },
      {
        name: 'change_event',
        fast: true,
        description: T.change,
        parameters: {
          type: 'OBJECT',
          properties: { event: S(T.evRef), title: S(T.evTitle), date: S(T.evDate), start_time: S(T.evStart), end_time: S(T.evEnd), place: S(T.evPlace) },
          required: ['event']
        },
        run(args, ctx) {
          const r = ctx.book('changeEvent', args.event, { title: args.title, date: args.date, time: args.start_time, end: args.end_time, place: args.place });
          if (!r.ok) return fail(r, 'event');
          return r.changed ? eventReply(r, T.changed) : { saved: false, entry: eventLine(r.item, th), instruction: T.unchanged };
        }
      },
      {
        name: 'cancel_event',
        fast: true,
        description: T.cancel,
        parameters: { type: 'OBJECT', properties: { event: S(T.evRef) }, required: ['event'] },
        run(args, ctx) {
          const r = ctx.book('removeEvent', args.event);
          return r.ok ? { removed: true, entry: eventLine(r.item, th), instruction: T.cancelled } : fail(r, 'event');
        }
      },
      {
        name: 'get_schedule',
        fast: true,
        description: T.schedule,
        parameters: { type: 'OBJECT', properties: { from_date: S(T.from), to_date: S(T.to) } },
        run(args, ctx) {
          const from = args.from_date ? book.parseDate(args.from_date) : book.today();
          const to = args.to_date ? book.parseDate(args.to_date) : (args.from_date ? from : book.addDays(from, 7));
          if (!from || !to) return { error: T.why.bad_date };
          const a = ctx.book('agenda', from, to >= from ? to : from);
          if (!a.ok) return fail(a);
          const out = {
            from: dayFull(a.from, th),
            to: dayFull(a.to, th),
            schedule: a.events.map((e) => eventLine(e, th)),
            open_todos: a.tasks.slice(0, 40).map((x) => taskLine(x, th))
          };
          out.instruction = out.schedule.length || out.open_todos.length ? T.readOut : T.nothing;
          return out;
        }
      },
      {
        name: 'find_in_notebook',
        fast: true,
        description: T.find,
        parameters: { type: 'OBJECT', properties: { query: S(T.query) }, required: ['query'] },
        run(args, ctx) {
          const r = ctx.book('search', args.query);
          if (!r.ok) return fail(r);
          return r.results.length
            ? { found: r.total, results: r.results.map((x) => anyLine(x, th)), instruction: T.found }
            : { found: 0, instruction: T.notFound };
        }
      },
      {
        name: 'get_current_time',
        fast: true,
        description: T.time,
        run() {
          const d = new Date();
          const t = book.today();
          const days = [];
          for (let i = 1; i <= 14; i++) days.push(dayFull(book.addDays(t, i), th));
          return {
            local_time: String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'),
            today: dayFull(t, th),
            time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
            coming_days: days,
            instruction: T.comingDays
          };
        }
      },
      {
        name: END,
        fast: true,
        description: T.end,
        run(args, ctx) {
          ctx.endCall();
          return { ok: true, instruction: T.ended };
        }
      }
    ];
  }

  /* ───────── Working a secretary out ───────── */

  function designer(opts, appLanguage, given) {
    return [
      'You are the character designer inside an app where people talk by voice with AI characters they set up themselves. This character is a personal secretary: a fictional AI assistant who keeps the user\'s notes, to-dos and schedule, and remembers how the user likes things.',
      '',
      'Below is what the user wrote about the secretary they want. ' + (opts.image
        ? 'The app will also send you one picture: the secretary\'s profile image.'
        : 'There is no picture for this secretary.'),
      'Work out who this secretary is as a person, then call the tool ' + SAVE + ' exactly once with the result. Do not say anything out loud: nobody can hear you, and only the tool call is used.',
      '',
      '# How to decide',
      '- What the user wrote is the truth. Never contradict it. Where it is silent, choose what makes a capable, likeable and trustworthy secretary, and keep everything consistent.',
      '- Name: ' + (given.name
        ? 'the app gives the name "' + given.name + '". Use exactly that, with name_source "given".'
        : 'use the name in the description (name_source "profile"). Only if it has none, invent a fitting first name for a person who speaks the secretary\'s language (name_source "invented").'),
      '- The picture shows a fictional character. Describe only what anyone can see in it: hair, clothes, colours, mood, setting, art style. Never try to recognise a real person and never name one. If no picture arrived or you cannot make it out, set saw_picture to false and rely on the description.',
      '- Gender and age: take them from the description when it states them. Otherwise judge from the picture. With no picture and no hint, choose freely; most secretaries are between 25 and 50.',
      '- Language: the language the user wants the secretary to speak. If the description names one, use it. Otherwise use the language the description is written in. If nothing was written, use ' + appLanguage + '.',
      '- Voice: a clear, warm or soft voice suits most secretaries. Pick what fits this one.',
      '- The fields the tool marks "' + appLanguage + '" must be written in ' + appLanguage + '. The fields it marks "in the secretary\'s own language" must be written in that language and in the secretary\'s own voice.',
      '- Keep every field as short as the tool asks.',
      '',
      '# What the user wrote about the secretary',
      given.profile || '(Nothing was written. Design a capable, warm and professional personal secretary who speaks ' + appLanguage + ', with a clear character of their own.)'
    ].join('\n');
  }

  function schemaText(app) {
    return {
      name: 'The secretary\'s name, exactly as the app or the description gives it.',
      gender: 'The secretary\'s gender. Use "other" for non-binary, agender or not human.',
      voice_leaning: 'Whether a feminine or a masculine speaking voice suits this secretary better.',
      language_code: 'BCP-47 code of the language the secretary speaks with the user, for example th, en-US, en-GB, en-AU, ja, ko, zh-Hans, es, fr, de, id, vi, hi.',
      voice_style: 'How the secretary\'s speaking voice should feel. soft: gentle and quiet. warm: kind and easy-going. bright: cheerful and energetic. clear: confident and direct. smooth: cool and unhurried.',
      role: app + 'The secretary\'s job title, in at most six words, for example "Personal secretary" or "Executive assistant".',
      tagline: app + 'One line that captures this secretary, at most twelve words.',
      backstory: app + 'The secretary\'s professional background in two or three sentences.',
      topics: app + 'Three to six things this secretary is especially good at, a few words each.',
      speaking_style: app + 'How the secretary talks with the person they work for, in two sentences: tone, pace, how formal, what they call themselves and the person, favourite polite particles or phrases.',
      own_words: 'In the secretary\'s own language. The secretary introducing themselves to the person they will work for: first person, three or four spoken sentences, exactly in their voice.',
      greeting: 'In the secretary\'s own language. The first thing the secretary says when the person calls for the first time: hello and their own name, in one or two short spoken sentences.',
      catchphrases: 'In the secretary\'s own language. Up to three short phrases the secretary likes to say, such as a way of confirming that something is noted.'
    };
  }

  VA.roles.add({
    id: 'secretary',
    rank: 10,
    icon: 'briefcase',
    needsInput: false,     // a secretary can be made from nothing but the role
    notebook: true,
    silenceMs: 900,        // people pause while they think of what to have noted
    designer: designer,
    schemaText: schemaText,
    persona: (c, o, th) => (th ? personaThai(c, o) : personaEnglish(c, o)),
    greeting: greeting,
    tools: tools,
    notices: notices
  });
})();
