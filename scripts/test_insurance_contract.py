"""Regression checks for the insurance checkout boundary and visible FAQ parity."""
import importlib.util
import unittest
from pathlib import Path


spec = importlib.util.spec_from_file_location(
    "site_contract", Path(__file__).resolve().parents[1] / "site-tools" / "validate_site.py"
)
contract = importlib.util.module_from_spec(spec)
spec.loader.exec_module(contract)


class InsuranceContract(unittest.TestCase):
    def test_insurance_checkout_exception_does_not_open_other_destinations(self):
        checkout = "https://school.texdds.com/addreset/3"
        self.assertTrue(contract.portal_link_allowed("insurance-discount/index.html", checkout))
        for url in (
            "https://school.texdds.com/addreset/1",
            "https://school.texdds.com/addreset/2",
            "https://stg.texdds.com/addreset/3",
            checkout + "?next=other",
            checkout + "/extra",
        ):
            self.assertFalse(contract.portal_link_allowed("insurance-discount/index.html", url), url)
        for path in ("index.html", "resources/index.html", "okf/offers/courses.json"):
            self.assertFalse(contract.portal_link_allowed(path, checkout), path)
        self.assertTrue(contract.portal_link_allowed("courses/index.html", "https://school.texdds.com/addreset/1"))

    def test_linked_faq_answer_preserves_punctuation_and_entities(self):
        html = '<article id="answer"><h3>Certificate &amp; course?</h3><p>Ask <a href="/">first</a>, then enroll.</p></article>'
        question = {
            "@id": "https://www.texdds.com/insurance-discount/#answer",
            "name": "Certificate & course?",
            "acceptedAnswer": {"text": "Ask first, then enroll."},
        }
        self.assertEqual(contract.faq_parity_errors(html, [question]), [])

    def test_schema_cannot_silently_drift_from_visible_faq(self):
        question = {"@id": "https://www.texdds.com/insurance-discount/#answer",
                    "name": "Can it dismiss a ticket?", "acceptedAnswer": {"text": "No."}}
        html = '<article id="answer"><h3>Can it dismiss a ticket?</h3><p>Yes.</p></article>'
        errors = contract.faq_parity_errors(html, [question])
        self.assertTrue(any("differs from visible answer" in error for error in errors))
        errors = contract.faq_parity_errors(html.replace('id="answer"', 'id="retired"'), [question])
        self.assertTrue(any("no visible answer" in error for error in errors))

    def test_faq_questions_must_be_visible_h3_headings(self):
        html = '<article id="answer"><strong>Question?</strong><p>Answer.</p></article>'
        question = {"@id": "https://www.texdds.com/insurance-discount/#answer",
                    "name": "Question?", "acceptedAnswer": {"text": "Answer."}}
        self.assertTrue(any("visible H3" in error for error in contract.faq_parity_errors(html, [question])))


if __name__ == "__main__":
    unittest.main()
