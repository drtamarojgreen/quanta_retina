// Internationalization: message catalogs agree across locales, every key the code uses exists,
// and no user-facing text is written straight into views, pages, or error messages.
//
//   catalog: group | path | json|yaml        (the first catalog of a group is the reference)
//   placeholder: group | regex                (captures a parameter name, e.g. \{(\w+)\})
//   uses: group | glob | regex [| plural]     (captures a key used in code; plural adds .one/.other)
//   report_unused: group                      (keys in the reference that no code uses)
//   pattern: label | weight | flags | regex   (literal UI text, over include/exclude)
#include <set>

#include "scan.hpp"

namespace sdd {
namespace {

using Catalog = std::map<std::string, std::string>;  // key -> text

std::vector<std::string> fields(const std::string& line) {
    std::vector<std::string> out;
    size_t start = 0;
    while (true) {
        const auto at = line.find(" | ", start);
        std::string part = line.substr(start, at == std::string::npos ? std::string::npos : at - start);
        part.erase(0, part.find_first_not_of(' '));
        part.erase(part.find_last_not_of(' ') + 1);
        out.push_back(part);
        if (at == std::string::npos) return out;
        start = at + 3;
    }
}

std::string unquote(std::string value) {
    value.erase(0, value.find_first_not_of(' '));
    value.erase(value.find_last_not_of(' ') + 1);
    if (value.size() >= 2 && (value.front() == '"' || value.front() == '\'') && value.back() == value.front()) value = value.substr(1, value.size() - 2);
    return value;
}

// One "key": "text" pair per line.
Catalog parse_json(const SourceFile& file) {
    Catalog catalog;
    static const std::regex entry(R"re(^\s*"((?:[^"\\]|\\.)+)"\s*:\s*"((?:[^"\\]|\\.)*)"\s*,?\s*$)re");
    for (const auto& line : file.lines) {
        std::smatch m;
        if (std::regex_match(line, m, entry)) catalog[m[1]] = m[2];
    }
    return catalog;
}

// Nested mappings with scalar leaves; the top-level locale key (en:, es:) is dropped.
Catalog parse_yaml(const SourceFile& file) {
    Catalog catalog;
    static const std::regex entry(R"re(^(\s*)("[^"]+"|'[^']+'|[A-Za-z0-9_]+):\s*(.*)$)re");
    std::vector<std::pair<size_t, std::string>> stack;  // indent, key
    for (const auto& line : file.lines) {
        if (line.find_first_not_of(' ') == std::string::npos || line[line.find_first_not_of(' ')] == '#') continue;
        std::smatch m;
        if (!std::regex_match(line, m, entry)) continue;
        const size_t indent = m[1].length();
        while (!stack.empty() && stack.back().first >= indent) stack.pop_back();
        const std::string key = unquote(m[2]);
        const std::string value = m[3];
        if (value.empty()) { stack.emplace_back(indent, key); continue; }
        std::string path;
        for (size_t i = 1; i < stack.size(); ++i) path += stack[i].second + ".";  // skip the locale
        if (stack.empty()) continue;
        catalog[path + key] = unquote(value);
    }
    return catalog;
}

std::set<std::string> parameters(const std::string& text, const std::regex& placeholder) {
    std::set<std::string> names;
    for (auto it = std::sregex_iterator(text.begin(), text.end(), placeholder); it != std::sregex_iterator(); ++it) names.insert((*it)[1]);
    return names;
}

class I18nCard : public Card {
public:
    std::string name() const override { return "i18n"; }
    std::string summary() const override { return "translations complete and consistent, no hardcoded UI text"; }

protected:
    void inspect(const Repository& repo, const Fact& fact, CardResult& result) const override {
        std::map<std::string, std::vector<std::pair<std::string, Catalog>>> groups;  // group -> [(path, catalog)]
        for (const auto& line : fact.all("catalog")) {
            const auto f = fields(line);
            if (f.size() != 3 || (f[2] != "json" && f[2] != "yaml")) throw std::runtime_error(fact.source() + ": 'catalog' needs 'group | path | json|yaml'");
            const SourceFile* file = repo.find(f[1]);
            if (!file) { result.findings.push_back({f[1], 0, "missing_catalog", "catalog file not found", 3}); continue; }
            groups[f[0]].emplace_back(f[1], f[2] == "json" ? parse_json(*file) : parse_yaml(*file));
        }
        std::map<std::string, std::regex> placeholders;
        for (const auto& line : fact.all("placeholder")) {
            const auto f = fields(line);
            placeholders.emplace(f.at(0), std::regex(f.at(1)));
        }

        double keys = 0;
        for (const auto& [group, catalogs] : groups) {
            if (catalogs.empty()) continue;
            const auto& [reference_path, reference] = catalogs.front();
            keys += static_cast<double>(reference.size());
            result.metrics["keys:" + group] = static_cast<double>(reference.size());
            if (reference.empty()) result.findings.push_back({reference_path, 0, "empty_catalog", "no messages found", 3});
            const auto placeholder = placeholders.find(group);
            for (size_t c = 1; c < catalogs.size(); ++c) {
                const auto& [path, catalog] = catalogs[c];
                for (const auto& [key, text] : reference) {
                    const auto it = catalog.find(key);
                    if (it == catalog.end()) { result.findings.push_back({path, 0, "missing_translation", key, 1}); continue; }
                    if (it->second.find_first_not_of(' ') == std::string::npos) result.findings.push_back({path, 0, "empty_translation", key, 1});
                    if (placeholder != placeholders.end() && parameters(text, placeholder->second) != parameters(it->second, placeholder->second)) {
                        result.findings.push_back({path, 0, "parameter_mismatch", key, 1});
                    }
                }
                for (const auto& [key, text] : catalog) {
                    if (!reference.count(key)) result.findings.push_back({path, 0, "extra_translation", key + " is not in " + reference_path, 0.5});
                }
            }
        }
        result.metrics["message_keys"] = keys;

        // Keys used in code must exist in the reference catalog.
        std::map<std::string, std::set<std::string>> used;
        for (const auto& line : fact.all("uses")) {
            const auto f = fields(line);
            if (f.size() < 3) throw std::runtime_error(fact.source() + ": 'uses' needs 'group | glob | regex [| plural]'");
            const bool plural = f.size() > 3 && f[3] == "plural";
            const std::regex key_regex(f[2]);
            for (const auto* file : repo.select({f[1]}, {})) {
                for (size_t i = 0; i < file->lines.size(); ++i) {
                    const auto& text = file->lines[i];
                    for (auto it = std::sregex_iterator(text.begin(), text.end(), key_regex); it != std::sregex_iterator(); ++it) {
                        const std::string key = (*it)[1];
                        const std::vector<std::string> wanted = plural ? std::vector<std::string>{key + ".one", key + ".other"} : std::vector<std::string>{key};
                        for (const auto& k : wanted) {
                            used[f[0]].insert(k);
                            const auto& group = groups[f[0]];
                            if (!group.empty() && !group.front().second.count(k)) {
                                result.findings.push_back({file->path, static_cast<int>(i + 1), "unknown_key", k + " is not in " + group.front().first, 1});
                            }
                        }
                    }
                }
            }
        }
        for (const auto& group : fact.all("report_unused")) {
            if (groups[group].empty()) continue;
            for (const auto& [key, text] : groups[group].front().second) {
                if (!used[group].count(key)) result.findings.push_back({groups[group].front().first, 0, "unused_key", key, 0.5});
            }
        }

        // Literal user-facing text in code.
        CardResult literals;
        scan_patterns(repo, fact, parse_patterns(fact, "pattern"), literals);
        result.metrics["files_scanned"] = literals.metrics["files_scanned"];
        result.metrics["untranslated_text"] = static_cast<double>(literals.findings.size());
        result.findings.insert(result.findings.end(), literals.findings.begin(), literals.findings.end());
    }
};

}  // namespace

std::unique_ptr<Card> make_i18n_card() { return std::make_unique<I18nCard>(); }

}  // namespace sdd
