"""Extract plain text from an uploaded project document."""

import io

MAX_BYTES = 5 * 1024 * 1024
MAX_CHARS = 20000


class DocumentError(ValueError):
    """Raised when an uploaded document cannot be read."""


def extract_text(filename: str, data: bytes) -> str:
    if len(data) > MAX_BYTES:
        raise DocumentError("The file is larger than 5 MB.")
    name = (filename or "").lower()
    if name.endswith((".txt", ".md", ".markdown")):
        text = data.decode("utf-8", errors="replace")
    elif name.endswith(".pdf"):
        try:
            from pypdf import PdfReader

            reader = PdfReader(io.BytesIO(data))
            text = "\n".join((page.extract_text() or "") for page in reader.pages)
        except ImportError as error:
            raise DocumentError("PDF support needs the pypdf package.") from error
        except Exception as error:
            raise DocumentError("The PDF could not be read.") from error
    elif name.endswith(".docx"):
        try:
            from docx import Document

            document = Document(io.BytesIO(data))
            text = "\n".join(paragraph.text for paragraph in document.paragraphs)
        except ImportError as error:
            raise DocumentError("Word support needs the python-docx package.") from error
        except Exception as error:
            raise DocumentError("The Word file could not be read.") from error
    else:
        raise DocumentError("Upload a .pdf, .docx, .txt or .md file.")
    text = text.strip()
    if len(text) < 20:
        raise DocumentError("No readable text was found in the file.")
    return text[:MAX_CHARS]
