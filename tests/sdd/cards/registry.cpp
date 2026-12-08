#include "card.hpp"

namespace sdd {

std::unique_ptr<Card> make_duplicated_code_card();
std::unique_ptr<Card> make_hardcoded_text_card();
std::unique_ptr<Card> make_placeholder_card();
std::unique_ptr<Card> make_weak_assertion_card();
std::unique_ptr<Card> make_consistency_card();
std::unique_ptr<Card> make_i18n_card();

std::unique_ptr<Card> make_card(const std::string& name) {
    if (name == "duplicated_code") return make_duplicated_code_card();
    if (name == "hardcoded_text") return make_hardcoded_text_card();
    if (name == "placeholders") return make_placeholder_card();
    if (name == "weak_assertions") return make_weak_assertion_card();
    if (name == "consistency") return make_consistency_card();
    if (name == "i18n") return make_i18n_card();
    return nullptr;
}

std::vector<std::string> card_names() { return {"duplicated_code", "hardcoded_text", "placeholders", "weak_assertions", "consistency", "i18n"}; }

}  // namespace sdd
