#include "scan.hpp"

namespace sdd {

bool allowed_by(const Fact& fact, const std::string& path, const std::string& label) {
    for (const auto& rule : fact.all("allow")) {
        const auto bar = rule.find('|');
        const std::string glob = rule.substr(0, bar == std::string::npos ? rule.size() : bar);
        std::string allowed = bar == std::string::npos ? "*" : rule.substr(bar + 1);
        const auto trim = [](std::string s) { s.erase(0, s.find_first_not_of(' ')); s.erase(s.find_last_not_of(' ') + 1); return s; };
        if (glob_match(trim(glob), path) && (trim(allowed) == "*" || trim(allowed) == label)) return true;
    }
    return false;
}

std::string clip(const std::string& text, size_t width) {
    std::string flat;
    for (const char c : text) flat += (c == '\t' ? ' ' : c);
    const auto start = flat.find_first_not_of(' ');
    flat = start == std::string::npos ? "" : flat.substr(start);
    if (flat.size() <= width) return flat;
    // Cut on a character boundary: never inside a multi-byte UTF-8 sequence.
    size_t cut = width - 1;
    while (cut > 0 && (static_cast<unsigned char>(flat[cut]) & 0xC0) == 0x80) --cut;
    return flat.substr(0, cut) + "…";
}

void scan_patterns(const Repository& repo, const Fact& fact, const std::vector<Pattern>& patterns, CardResult& result) {
    const auto files = files_in_scope(repo, fact);
    result.metrics["files_scanned"] = static_cast<double>(files.size());
    for (const auto* file : files) {
        for (size_t i = 0; i < file->lines.size(); ++i) {
            for (const auto& pattern : patterns) {
                if (!std::regex_search(file->lines[i], pattern.regex)) continue;
                if (allowed_by(fact, file->path, pattern.label)) continue;
                result.findings.push_back({file->path, static_cast<int>(i + 1), pattern.label, clip(file->lines[i]), pattern.weight});
                result.metrics[pattern.label] += 1;
                break;  // one finding per line
            }
        }
    }
}

}  // namespace sdd
