# Word-шаблон вопросов недельного теста и тестовые примеры к нему.
# Запуск: python tools/make-docx-template.py  → docs/weekly-template.docx, tests/fixtures/*.docx
# Правило шаблона одно: таблица «№ | Сұрақ | Жауабы», одна строка — один вопрос.
import os, sys
from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

ROOT = os.path.join(os.path.dirname(__file__), '..')
NAVY = RGBColor(0x1E, 0x3A, 0x8A)
GREY = RGBColor(0x64, 0x74, 0x8B)


def shade(cell, hex_fill):
    tcPr = cell._tc.get_or_add_tcPr()
    sh = OxmlElement('w:shd')
    sh.set(qn('w:val'), 'clear'); sh.set(qn('w:color'), 'auto'); sh.set(qn('w:fill'), hex_fill)
    tcPr.append(sh)


def set_widths(table, widths):
    for row in table.rows:
        for cell, w in zip(row.cells, widths):
            cell.width = w


def text(cell, s, bold=False, color=None, size=11, align=None):
    p = cell.paragraphs[0]
    p.text = ''
    if align: p.alignment = align
    # верхний индекс: «^2», нижний: «_2» — только для примеров
    import re
    for part in re.split(r'(\^\S|_\S)', s):
        if not part: continue
        r = p.add_run(part[1:] if part[0] in '^_' and len(part) == 2 else part)
        r.bold = bold; r.font.size = Pt(size)
        if color: r.font.color.rgb = color
        if part[0] == '^' and len(part) == 2: r.font.superscript = True
        if part[0] == '_' and len(part) == 2: r.font.subscript = True


def build(info=None, questions=None, rows=10):
    doc = Document()
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Cm(21), Cm(29.7)
    sec.left_margin = sec.right_margin = Cm(1.8)
    sec.top_margin = sec.bottom_margin = Cm(1.5)
    st = doc.styles['Normal']; st.font.name = 'Arial'; st.font.size = Pt(11)

    h = doc.add_paragraph()
    r = h.add_run('Апталық тест — сұрақтар мен жауаптар'); r.bold = True; r.font.size = Pt(15); r.font.color.rgb = NAVY
    h2 = doc.add_paragraph()
    r = h2.add_run('Недельный тест — вопросы и ответы'); r.font.size = Pt(11); r.font.color.rgb = GREY

    for kk, ru in [
        ('Тек кестелерді толтырыңыз: бір жол — бір сұрақ (10-нан көп емес).', 'Заполните только таблицы: одна строка — один вопрос (не больше 10).'),
        ('«Жауабы» — дұрыс жауап, бланкке шықпайды, тексеруде мұғалімге көрінеді.', '«Ответ» — правильный ответ, на бланк не печатается, виден учителю при проверке.'),
        ('Суретті, графикті, формуланы сұрақ ұяшығына қойыңыз — бланкке басылады. Бос жолдарды қалдыра беріңіз.', 'Рисунок, график, формулу вставьте в ячейку вопроса — они напечатаются на бланке. Пустые строки можно оставить.'),
    ]:
        p = doc.add_paragraph(style='List Bullet')
        a = p.add_run(kk + ' '); a.font.size = Pt(9.5)
        b = p.add_run(ru); b.font.size = Pt(9.5); b.font.color.rgb = GREY
        p.paragraph_format.space_after = Pt(0)

    doc.add_paragraph()
    info = info or {}
    t = doc.add_table(rows=4, cols=2); t.style = 'Table Grid'
    for i, (label, key) in enumerate([('Пән / Предмет', 'subject'), ('Апта № / Неделя', 'week'), ('Күні / Дата', 'date'), ('Тақырып / Тема', 'topic')]):
        text(t.cell(i, 0), label, bold=True, size=10); shade(t.cell(i, 0), 'EEF2FF')
        text(t.cell(i, 1), info.get(key, ''))
    set_widths(t, [Cm(4.2), Cm(13.2)])

    doc.add_paragraph()
    questions = questions or []
    n = max(rows, len(questions))
    q = doc.add_table(rows=n + 1, cols=3); q.style = 'Table Grid'
    for c, label in enumerate(['№', 'Сұрақ / Вопрос', 'Жауабы / Ответ']):
        text(q.cell(0, c), label, bold=True, size=10, align=WD_ALIGN_PARAGRAPH.CENTER if c == 0 else None)
        shade(q.cell(0, c), 'DBEAFE')
    for i in range(n):
        text(q.cell(i + 1, 0), str(i + 1), bold=True, align=WD_ALIGN_PARAGRAPH.CENTER)
        if i < len(questions):
            text(q.cell(i + 1, 1), questions[i][0])
            text(q.cell(i + 1, 2), questions[i][1])
    set_widths(q, [Cm(1.1), Cm(11.6), Cm(4.7)])
    return doc


if __name__ == '__main__':
    os.makedirs(os.path.join(ROOT, 'tests', 'fixtures'), exist_ok=True)
    build().save(os.path.join(ROOT, 'docs', 'weekly-template.docx'))
    # пример: химия с верхними индексами из Word, 11 строк (лишняя — проверка обрезки), пустая строка
    chem = [
        ('Оттек атомының электрондық конфигурациясын жазыңыз.', '1s^2 2s^2 2p^4'),
        ('Су молекуласының формуласы', 'H_2O'),
        ('Темір атомының сыртқы энергетикалық деңгейінде неше электрон бар?', '2'),
        ('', ''),
        ('Период бойынша солдан оңға қарай бейметалдық қасиет\nқалай өзгереді?', 'артады'),
    ]
    build({'subject': 'Химия', 'week': '12', 'date': '28.11.2026', 'topic': 'Электрондық конфигурация'}, chem) \
        .save(os.path.join(ROOT, 'tests', 'fixtures', 'weekly-chem.docx'))
    # пример без таблицы: просто нумерованные вопросы, потом «Жауаптар» с ключами
    d = Document()
    d.add_paragraph('Тарих, 12-апта')
    for i, s in enumerate(['Алтын Орда мемлекетінде ислам дінін жариялаған хан?', '1357 жылы Жәнібек ханды өлтірген билеуші', 'Моңғол заңдар жинағы'], 1):
        d.add_paragraph(f'{i}. {s}')
    d.add_paragraph('Жауаптар:')
    for i, s in enumerate(['Өзбек', 'Бердібек', 'Жаса'], 1):
        d.add_paragraph(f'{i}) {s}')
    d.save(os.path.join(ROOT, 'tests', 'fixtures', 'weekly-plain.docx'))
    # пример с рисунками: вопрос-картинка без текста и вопрос «текст + рисунок»
    from PIL import Image, ImageDraw
    import io
    png = io.BytesIO()
    im = Image.new('RGB', (400, 120), 'white'); dr = ImageDraw.Draw(im)
    dr.rectangle((20, 20, 380, 100), outline='black', width=3); dr.line((20, 100, 380, 20), fill='black', width=3)
    im.save(png, 'PNG')
    pic = build({'subject': 'Физика'}, [('Суретке қараңыз:', '10 Н'), ('', 'ж')])
    tbl = pic.tables[1]
    for r in (1, 2):
        png.seek(0)
        tbl.cell(r, 1).paragraphs[-1].add_run().add_picture(png, width=Cm(8))
    pic.save(os.path.join(ROOT, 'tests', 'fixtures', 'weekly-picture.docx'))
    print('ok')
