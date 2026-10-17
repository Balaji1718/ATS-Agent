"""Export tailored or edited resumes to genuine, beautifully formatted Microsoft Word (.docx) documents.

Uses python-docx to construct an editable, ATS-compatible document with clean
typography, structured sections, bullet points, and proper margins.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import docx
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

from .extract import tex_to_text


def _add_bottom_border(paragraph: docx.text.paragraph.Paragraph, color: str = "CBD5E1", sz: str = "6") -> None:
    """Add a subtle horizontal bottom border under a section heading."""
    pPr = paragraph._element.get_or_add_pPr()
    pBdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), sz)
    bottom.set(qn("w:space"), "2")
    bottom.set(qn("w:color"), color)
    pBdr.append(bottom)
    pPr.append(pBdr)


def _clean_latex_line(text: str) -> str:
    """Strip residual LaTeX macros from a single line."""
    t = text.strip()
    t = re.sub(r"\\textbf\{([^{}]*)\}", r"\1", t)
    t = re.sub(r"\\textit\{([^{}]*)\}", r"\1", t)
    t = re.sub(r"\\emph\{([^{}]*)\}", r"\1", t)
    t = re.sub(r"\\small\{([^{}]*)\}", r"\1", t)
    t = re.sub(r"\\href\{[^{}]*\}\{([^{}]*)\}", r"\1", t)
    t = re.sub(r"\\url\{([^{}]*)\}", r"\1", t)
    t = re.sub(r"\\[A-Za-z@]+", " ", t)
    t = t.replace("{", "").replace("}", "")
    t = t.replace(r"\&", "&").replace(r"\%", "%").replace(r"\_", "_").replace(r"\$", "$")
    t = re.sub(r"\s+", " ", t).strip()
    return t


def parse_latex_resume_structure(tex_source: str) -> Dict[str, any]:
    """Parse LaTeX resume into structured sections, candidate info, and items."""
    # 1. Candidate Name
    name_match = re.search(r"\{\\Huge\s*\\textbf\{([^{}]+)\}\}", tex_source) or \
                 re.search(r"\\textbf\{\\Huge\s*([^{}]+)\}", tex_source) or \
                 re.search(r"\{\\Huge\s*([^{}\\]+)\}", tex_source) or \
                 re.search(r"\\Huge\s*([A-Za-z\s]+)\\", tex_source)
    candidate_name = name_match.group(1).strip() if name_match else "Resume"

    # 2. Contact lines from \begin{center} ... \end{center}
    center_match = re.search(r"\\begin\{center\}(.*?)\\end\{center\}", tex_source, re.DOTALL)
    contact_parts: List[str] = []
    if center_match:
        center_text = center_match.group(1)
        # extract emails
        for email in re.findall(r"[\w.+-]+@[\w-]+\.[\w.-]+", center_text):
            if email not in contact_parts:
                contact_parts.append(email)
        # extract phone
        phones = re.findall(r"\+?\d[\d\s-]{8,15}\d", center_text)
        for ph in phones:
            cleaned_ph = ph.strip()
            if cleaned_ph not in contact_parts:
                contact_parts.append(cleaned_ph)
        # extract location or plain strings separated by $|$
        for segment in re.split(r"\\\|\s*|\|\s*|\\\\", center_text):
            seg_clean = _clean_latex_line(segment)
            if seg_clean and len(seg_clean) > 2 and seg_clean not in contact_parts:
                if not any(k in seg_clean.lower() for k in ["balaji m", "huge", "center"]):
                    contact_parts.append(seg_clean)

    # 3. Parse Sections
    # Split by \section*{...} or \section{...}
    section_pattern = re.compile(r"\\section\*?\{([^}]+)\}")
    matches = list(section_pattern.finditer(tex_source))
    sections: List[Dict[str, any]] = []

    for i, m in enumerate(matches):
        sec_title = m.group(1).strip()
        start = m.end()
        end = matches[i + 1].start() if i + 1 < len(matches) else len(tex_source)
        sec_body = tex_source[start:end]
        sections.append({
            "title": sec_title,
            "raw": sec_body,
        })

    return {
        "candidate_name": candidate_name,
        "contact_info": contact_parts,
        "sections": sections,
    }


def export_tex_to_docx(tex_source: str, output_path: Path) -> Path:
    """Generate a genuine Microsoft Word (.docx) document from LaTeX resume source."""
    output_path = Path(output_path).resolve()
    output_path.parent.mkdir(parents=True, exist_ok=True)

    doc = docx.Document()

    # Configure Margins: 0.6 inch
    for s in doc.sections:
        s.top_margin = Inches(0.55)
        s.bottom_margin = Inches(0.55)
        s.left_margin = Inches(0.65)
        s.right_margin = Inches(0.65)

    # Base styling
    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(10)
    normal.font.color.rgb = RGBColor(30, 41, 59) # Slate-800
    normal.paragraph_format.line_spacing = 1.15
    normal.paragraph_format.space_before = Pt(0)
    normal.paragraph_format.space_after = Pt(2)

    parsed = parse_latex_resume_structure(tex_source)

    # 1. Candidate Name Header
    name_p = doc.add_paragraph()
    name_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    name_p.paragraph_format.space_before = Pt(0)
    name_p.paragraph_format.space_after = Pt(2)
    name_run = name_p.add_run(parsed["candidate_name"])
    name_run.font.name = "Calibri"
    name_run.font.size = Pt(20)
    name_run.bold = True
    name_run.font.color.rgb = RGBColor(15, 23, 42) # Slate-900

    # 2. Contact Information
    if parsed["contact_info"]:
        contact_p = doc.add_paragraph()
        contact_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        contact_p.paragraph_format.space_before = Pt(0)
        contact_p.paragraph_format.space_after = Pt(8)
        contact_text = "  |  ".join(parsed["contact_info"][:6])
        c_run = contact_p.add_run(contact_text)
        c_run.font.name = "Calibri"
        c_run.font.size = Pt(9)
        c_run.font.color.rgb = RGBColor(71, 85, 105) # Slate-600

    # 3. Sections
    for sec in parsed["sections"]:
        sec_title = sec["title"]
        body = sec["raw"]

        # Section Heading
        h_p = doc.add_paragraph()
        h_p.paragraph_format.space_before = Pt(8)
        h_p.paragraph_format.space_after = Pt(3)
        h_p.paragraph_format.keep_with_next = True
        _add_bottom_border(h_p, color="94A3B8", sz="6") # 0.75pt border
        h_run = h_p.add_run(sec_title.upper())
        h_run.font.name = "Calibri"
        h_run.font.size = Pt(11)
        h_run.bold = True
        h_run.font.color.rgb = RGBColor(15, 23, 42)

        # Parse Section Content
        # Handle subheadings: \resumeSubheading{Degree/Role}{Dates}{Org/Company}{Details}
        subheadings = list(re.finditer(
            r"\\resumeSubheading\{([^}]+)\}\{([^}]+)\}\{([^}]+)\}\{([^}]*)\}",
            body
        ))
        if subheadings:
            for sh in subheadings:
                left1 = _clean_latex_line(sh.group(1))
                right1 = _clean_latex_line(sh.group(2))
                left2 = _clean_latex_line(sh.group(3))
                right2 = _clean_latex_line(sh.group(4))

                sh_p1 = doc.add_paragraph()
                sh_p1.paragraph_format.space_before = Pt(3)
                sh_p1.paragraph_format.space_after = Pt(1)
                sh_p1.paragraph_format.keep_with_next = True
                r_l1 = sh_p1.add_run(left1)
                r_l1.bold = True
                if right1:
                    r_sp = sh_p1.add_run(f"  ({right1})")
                    r_sp.italic = True
                    r_sp.font.color.rgb = RGBColor(100, 116, 139)

                if left2 or right2:
                    sh_p2 = doc.add_paragraph()
                    sh_p2.paragraph_format.space_before = Pt(0)
                    sh_p2.paragraph_format.space_after = Pt(2)
                    sh_p2.paragraph_format.keep_with_next = True
                    r_l2 = sh_p2.add_run(left2)
                    r_l2.font.color.rgb = RGBColor(51, 65, 85)
                    if right2:
                        r_r2 = sh_p2.add_run(f" — {right2}")
                        r_r2.font.color.rgb = RGBColor(71, 85, 105)

        # Check for Project Headings: \textbf{Project Name -- Subtitle}\\ \textit{Tech stack}
        project_blocks = list(re.finditer(
            r"\\textbf\{([^}]+)\}\\\\?\s*(?:\\textit\{([^}]+)\})?",
            body
        ))
        if project_blocks and not subheadings:
            for pb in project_blocks:
                proj_title = _clean_latex_line(pb.group(1))
                proj_tech = _clean_latex_line(pb.group(2)) if pb.group(2) else ""
                pb_p = doc.add_paragraph()
                pb_p.paragraph_format.space_before = Pt(4)
                pb_p.paragraph_format.space_after = Pt(1)
                pb_p.paragraph_format.keep_with_next = True
                r_pt = pb_p.add_run(proj_title)
                r_pt.bold = True
                if proj_tech:
                    pb_tech = doc.add_paragraph()
                    pb_tech.paragraph_format.space_before = Pt(0)
                    pb_tech.paragraph_format.space_after = Pt(2)
                    pb_tech.paragraph_format.keep_with_next = True
                    r_tech = pb_tech.add_run(proj_tech)
                    r_tech.italic = True
                    r_tech.font.color.rgb = RGBColor(71, 85, 105)

        # Parse Bullet Items: \resumeItem{...} or \item ...
        items = list(re.finditer(r"\\resumeItem\{([^}]+(?:\}[^}]+)*)\}", body))
        if not items:
            items = list(re.finditer(r"\\item\s+([^\n\\]+)", body))

        if items:
            for it in items:
                raw_item = it.group(1)
                # check if item has bold lead-in like \textbf{Languages:} Java...
                bold_lead_m = re.match(r"^\\textbf\{([^}]+)\}\s*:?\s*(.*)$", raw_item)
                b_p = doc.add_paragraph(style="List Bullet")
                b_p.paragraph_format.space_before = Pt(0)
                b_p.paragraph_format.space_after = Pt(1.5)

                if bold_lead_m:
                    lead_txt = _clean_latex_line(bold_lead_m.group(1))
                    rest_txt = _clean_latex_line(bold_lead_m.group(2))
                    r_lead = b_p.add_run(f"{lead_txt}: ")
                    r_lead.bold = True
                    b_p.add_run(rest_txt)
                else:
                    item_text = _clean_latex_line(raw_item)
                    b_p.add_run(item_text)

        # If neither subheadings nor items were found, treat as plain text paragraph (e.g. Career Objective)
        if not subheadings and not items and not project_blocks:
            clean_plain = _clean_latex_line(body)
            if clean_plain:
                para = doc.add_paragraph()
                para.paragraph_format.space_before = Pt(2)
                para.paragraph_format.space_after = Pt(4)
                para.add_run(clean_plain)

    doc.save(str(output_path))
    return output_path
