const CANONICAL_TAXONOMY = {
    "Fundamente": [
        "Operatori si expresii",
        "Structuri de control",
        "Complexitati",
        "Pseudocod"
    ],
    "Organizarea Datelor": [
        "Vectori",
        "Matrice",
        "Siruri de caractere",
        "Structuri de date (struct)"
    ],
    "Subprograme": [
        "Transmitere prin valoare",
        "Transmitere prin referinta",
        "Recursivitate"
    ],
    "Backtracking": [
        "Teorie si aplicare practica"
    ],
    "Grafuri si Arbori": [
        "Grafuri orientate",
        "Grafuri neorientate",
        "Arbori"
    ]
};

const CANONICAL_CATEGORIES = Object.keys(CANONICAL_TAXONOMY);

module.exports = {
    CANONICAL_TAXONOMY,
    CANONICAL_CATEGORIES
};
