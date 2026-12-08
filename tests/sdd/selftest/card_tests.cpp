// Self-tests for the SDD cards: each card must find what it claims to find, and leave clean
// code alone. Fixtures are in-memory repositories, so these tests never depend on the real tree.
#include <functional>
#include <set>
#include <iostream>
#include <stdexcept>
#include <string>

#include "cards/card.hpp"
#include "cards/scan.hpp"

using namespace sdd;

namespace {

int failures = 0, passes = 0;

void check(bool condition, const std::string& what) {
    if (condition) { ++passes; return; }
    ++failures;
    std::cout << "  FAILED: " << what << "\n";
}

template <typename T>
void check_equal(const T& actual, const T& expected, const std::string& what) {
    if (actual == expected) { ++passes; return; }
    ++failures;
    std::cout << "  FAILED: " << what << " (expected " << expected << ", got " << actual << ")\n";
}

SourceFile file(const std::string& path, std::initializer_list<std::string> lines) { return {path, std::vector<std::string>(lines)}; }

CardResult run(const std::string& card, const std::string& fact, std::vector<SourceFile> files) {
    return make_card(card)->run(Repository::from_files(std::move(files)), Fact::parse(fact, card + ".fact"));
}

void test(const std::string& name, const std::function<void()>& body) {
    const int before = failures;
    try { body(); }
    catch (const std::exception& error) { ++failures; std::cout << "  FAILED: " << name << " threw " << error.what() << "\n"; }
    std::cout << (failures == before ? "  passed  " : "  FAILED  ") << name << "\n";
}

}  // namespace

// Runs a card with one of the real facts in tests/sdd/facts, ignoring its include globs.
CardResult run_real(const std::string& facts_dir, const std::string& name, std::vector<SourceFile> files) {
    Fact fact = Fact::load(facts_dir + "/" + name + ".fact");
    std::string text = "include: **\n";
    for (const auto& key : {"card", "penalty", "allowed"}) if (!fact.get(key).empty()) text += std::string(key) + ": " + fact.get(key) + "\n";
    for (const auto& key : {"pattern", "assertion", "weak", "allow"}) for (const auto& value : fact.all(key)) text += std::string(key) + ": " + value + "\n";
    return make_card(fact.get("card"))->run(Repository::from_files(std::move(files)), Fact::parse(text, fact.source()));
}

void real_fact_tests(const std::string& facts_dir) {
    test("real hardcoded_text fact: secrets and endpoints are found, look-alikes are not", [&] {
        const auto result = run_real(facts_dir, "hardcoded_text", {file("app/x.rb", {
            "DEFAULT_REGISTRATION_TOKEN = \"tjg_web_services\".freeze",
            "key = ENV.fetch(\"SECRET_KEY_BASE\", \"dev-secret-value\")",
            "units = { \"per_token\" => \"tokens\" }",
            "add_check_constraint :t, \"unit IN ('per_hour', 'per_token', 'per_use')\"",
            "url = new URL(req.url, 'http://localhost')",
            "backend = 'http://127.0.0.1:3000'"})});
        std::vector<std::string> labels;
        for (const auto& f : result.findings) labels.push_back(f.label + "@" + std::to_string(f.line));
        check_equal(labels.size(), size_t(3), "token, secret fallback, and endpoint only");
        check(labels.size() == 3 && labels[0] == "credential@1" && labels[1] == "secret_fallback@2" && labels[2] == "local_endpoint@6", "which lines");
    });

    test("real placeholders fact: a variable called pending and HTML placeholders are not stubs", [&] {
        const auto result = run_real(facts_dir, "placeholders", {file("x.js", {
            "pending.de([{ id: 'new' }]);", "<input placeholder=\"Email\">", "  pending", "// implement node events here"})});
        check_equal(result.findings.size(), size_t(2), "the pending statement and the implement-here comment");
    });

    test("real weak_assertions fact: predicates are strong, bare truthiness is weak", [&] {
        const auto result = run_real(facts_dir, "weak_assertions", {file("t.test.js", {
            "assert.ok(rows.some(row => row.includes('1,910')));", "assert.ok(Math.abs(x - 0.1) < 1e-9);", "assert.ok(user);", "assert.equal(total, 4);"})});
        check_equal(result.findings.size(), size_t(1), "only assert.ok(user)");
        check(!result.findings.empty() && result.findings[0].line == 3, "line 3");
    });
}

int main(int argc, char** argv) {
    std::cout << "SDD card self-tests\n";

    test("facts parse repeated keys, numbers, and requirements; malformed lines are errors", [] {
        const Fact fact = Fact::parse("# comment\ncard: x\nrequirement: one\nrequirement: two\ninclude: a/**\ninclude: b/**\nweight: 2.5\n");
        check_equal(fact.get("card"), std::string("x"), "card");
        check_equal(fact.requirement(), std::string("one two"), "requirement joins lines");
        check_equal(fact.all("include").size(), size_t(2), "repeated include");
        check_equal(fact.number("weight", 0), 2.5, "weight");
        check_equal(fact.number("missing", 7), 7.0, "fallback");
        bool threw = false;
        try { Fact::parse("no colon here"); } catch (const std::runtime_error&) { threw = true; }
        check(threw, "a line without 'key:' is rejected");
    });

    test("globs match files, directories at any depth, and nothing else", [] {
        check(glob_match("app/**/*.rb", "app/x.rb"), "** matches zero directories");
        check(glob_match("app/**/*.rb", "app/a/b/x.rb"), "** matches several directories");
        check(!glob_match("app/**/*.rb", "app/x.rbx"), "extension is exact");
        check(!glob_match("app/*.rb", "app/a/x.rb"), "* does not cross /");
        check(glob_match("**/node_modules/**", "app/frontend/node_modules/x.js"), "nested directory");
        check(!glob_match("docs/js/**", "docs/jsx/a.js"), "directory name is exact");
    });

    const std::string duplicate_fact = "card: duplicated_code\ninclude: **/*.rb\nmin_block_lines: 6\npenalty: 10\nignore_line: #.*\nignore_line: end\n";
    test("duplicated code: a shared block of 6 significant lines is reported once, at its copy", [&] {
        const auto block = {std::string("a = 1"), std::string("b = 2"), std::string("# comments do not count"), std::string("c = a + b"),
                            std::string("d = c * 2"), std::string("e = d - 1"), std::string("f = e / 3")};
        SourceFile one{"one.rb", block}, two{"two.rb", {"x = 0"}};
        two.lines.insert(two.lines.end(), block.begin(), block.end());
        const auto result = run("duplicated_code", duplicate_fact, {one, two});
        check_equal(result.findings.size(), size_t(1), "one duplicate block");
        check(!result.findings.empty() && result.findings[0].file == "two.rb" && result.findings[0].line == 2, "reported at the copy's first line");
        check_equal(result.score, 90.0, "penalty per block");
    });

    test("duplicated code: shorter repeats and whitespace-only differences", [&] {
        const auto five = run("duplicated_code", duplicate_fact,
            {file("a.rb", {"p", "q", "r", "s", "t"}), file("b.rb", {"p", "q", "r", "s", "t"})});
        check_equal(five.findings.size(), size_t(0), "5 lines are below the threshold");
        const auto spaced = run("duplicated_code", duplicate_fact,
            {file("a.rb", {"a  =  1", "b = 2", "c = 3", "d = 4", "e = 5", "f = 6"}), file("b.rb", {"  a = 1", "b =   2", "c = 3", "d = 4", "e = 5", "f = 6"})});
        check_equal(spaced.findings.size(), size_t(1), "whitespace is normalised");
    });

    const std::string hardcoded_fact =
        "card: hardcoded_text\ninclude: **\npenalty: 10\n"
        "pattern: credential | 3 | icase | (password|secret|token)\\w*[\"']?\\s*(=|:)\\s*[\"'][^\"'\\s]{4,}[\"']\n"
        "pattern: local_endpoint | 1 | icase | https?://(localhost|127\\.0\\.0\\.1)\n"
        "allow: config/** | local_endpoint\n";
    test("hardcoded text: literal credentials and endpoints are found; lookups and allowed files are not", [&] {
        const auto result = run("hardcoded_text", hardcoded_fact, {
            file("app/a.js", {"const password = 'hunter2!';", "const token = process.env.TOKEN;", "fetch('http://localhost:3000/x')"}),
            file("config/dev.js", {"const url = 'http://127.0.0.1:3000';"})});
        check_equal(result.findings.size(), size_t(2), "credential and endpoint in app code");
        check(result.findings.size() == 2 && result.findings[0].label == "credential" && result.findings[1].label == "local_endpoint", "labels");
        check_equal(result.score, 60.0, "weights 3 + 1 at penalty 10");
    });

    const std::string placeholder_fact =
        "card: placeholders\ninclude: **\npenalty: 10\n"
        "pattern: unfinished_marker | 2 |  | \\b(TODO|FIXME)\\b\n"
        "pattern: empty_step | 2 |  | ^\\s*(Given|When|Then)\\(.*\\)\\s*\\{\\s*\\}\\s*$\n";
    test("placeholders: markers and empty steps are found; an HTML placeholder attribute is not", [&] {
        const auto result = run("placeholders", placeholder_fact, {
            file("steps.rb", {"Given(\"the server is stopped\") { }", "When(\"x\") { do_it }"}),
            file("page.html", {"<input placeholder=\"Email\">", "<!-- TODO: remove -->"})});
        check_equal(result.findings.size(), size_t(2), "empty step and TODO");
        check_equal(result.metrics.at("unfinished_marker"), 1.0, "marker counted");
    });

    const std::string weak_fact =
        "card: weak_assertions\ninclude: **\n"
        "assertion: expect | 1 |  | \\bexpect\\s*\\(\n"
        "weak: truthiness | 1 |  | \\bbe_truthy\\b\n"
        "weak: compiled_out | 2 |  | ^\\s*assert\\s*\\(\n"
        "allow: **/*.js | compiled_out\n";
    test("weak assertions: the score is the share of strong assertions", [&] {
        const auto result = run("weak_assertions", weak_fact, {file("a_spec.rb", {
            "expect(total).to eq(4)", "expect(name).to eq(\"x\")", "expect(flag).to be_truthy", "expect(list).to contain_exactly(1, 2)"})});
        check_equal(result.metrics.at("assertions"), 4.0, "assertions counted");
        check_equal(result.findings.size(), size_t(1), "one weak");
        check_equal(result.score, 75.0, "3 of 4 strong");
    });

    test("weak assertions: C++ assert() is weak but node's assert() is allowed", [&] {
        const auto result = run("weak_assertions", weak_fact, {
            file("t.cpp", {"expect(x == 1);", "    assert(x == 1);"}), file("t.js", {"expect(1);", "assert(x);"})});
        check_equal(result.findings.size(), size_t(1), "only the C++ assert");
        check(!result.findings.empty() && result.findings[0].file == "t.cpp", "in the C++ file");
    });

    const std::string consistency_fact =
        "card: consistency\npenalty: 20\n"
        "set: backend | types.rb | TYPES = %w\\[[^\\]]*\\] | (?:\\[| )([a-z_]+)(?= |\\])\n"
        "set: frontend | types.js | TYPES = \\[[\\s\\S]*?\\] | '([A-Z_]+)' | lower\n"
        "equal: backend, frontend\n";
    test("consistency: matching lists pass; a difference is reported with what is missing and extra", [&] {
        const auto same = run("consistency", consistency_fact, {
            file("types.rb", {"TYPES = %w[data_flow review].freeze"}), file("types.js", {"TYPES = ['DATA_FLOW',", "'REVIEW']"})});
        check_equal(same.findings.size(), size_t(0), "lists agree");
        check_equal(same.score, 100.0, "full score");
        const auto drift = run("consistency", consistency_fact, {
            file("types.rb", {"TYPES = %w[data_flow review].freeze"}), file("types.js", {"TYPES = ['DATA_FLOW', 'TELEPORT']"})});
        check_equal(drift.findings.size(), size_t(1), "one mismatch");
        check(!drift.findings.empty() && drift.findings[0].message == "frontend differs from backend: missing review; extra teleport", "message names the difference");
        check_equal(drift.score, 80.0, "penalised");
    });

    test("consistency: a missing file or block is a finding, not a silent pass", [&] {
        const auto result = run("consistency", consistency_fact, {file("types.rb", {"nothing to see"})});
        check_equal(result.findings.size(), size_t(2), "a missing block in types.rb and a missing types.js");
        check(result.findings.size() == 2 && result.findings[0].label == "missing_block" && result.findings[1].label == "missing_file", "labels");
    });

    test("scores never go below zero and pass_score decides pass/fail", [&] {
        const auto result = run("placeholders", placeholder_fact + "pass_score: 50\n", {file("a.rb", {"# TODO", "# TODO", "# TODO", "# TODO", "# TODO", "# TODO"})});
        check_equal(result.score, 0.0, "floored at zero");
        check(!result.passed(), "below pass_score fails");
    });

    test("a card whose scope matches no files fails instead of scoring 100", [&] {
        const auto result = run("placeholders", placeholder_fact.substr(0, 0) + "card: placeholders\ninclude: nowhere/**\npattern: unfinished_marker | 2 |  | TODO\n", {file("a.rb", {"x"})});
        check_equal(result.score, 0.0, "empty scope scores zero");
        check(!result.findings.empty() && result.findings.back().label == "empty_scope", "reported as empty_scope");
    });

    test("pattern flags are validated, so a missing flags field is an error, not a different regex", [&] {
        bool threw = false;
        try { run("placeholders", "card: placeholders\ninclude: **\npattern: x | 1 | foo|bar\n", {file("a.rb", {"x"})}); }
        catch (const std::runtime_error&) { threw = true; }
        check(threw, "flags 'foo' rejected");
    });

    test("consistency: a whole-file set over a large file does not overflow the stack", [&] {
        SourceFile big{"catalog.yml", {}};
        for (int i = 0; i < 4000; ++i) { big.lines.push_back("type_" + std::to_string(i) + ":"); big.lines.push_back("  label: \"Some label text\""); }
        SourceFile copy = big; copy.path = "copy.yml";
        const auto result = run("consistency", "card: consistency\nset: a | catalog.yml | * | \\n([a-z_0-9]+):\\n\nset: b | copy.yml | * | \\n([a-z_0-9]+):\\n\nequal: a, b\n", {big, copy});
        check_equal(result.findings.size(), size_t(0), "same sets");
        check_equal(result.metrics.at("items:a"), 3999.0, "items found (the first key has no preceding newline)");
        bool threw = false;
        try { run("consistency", "card: consistency\nset: a | catalog.yml | * | x | upper\n", {big}); } catch (const std::runtime_error&) { threw = true; }
        check(threw, "an unknown fifth field is rejected");
    });

    test("findings are clipped on UTF-8 character boundaries", [&] {
        const std::string text = std::string(98, 'a') + "“quoted”";
        const std::string clipped = clip(text, 100);
        bool valid = true;
        for (size_t i = 0; i < clipped.size();) {
            const unsigned char c = static_cast<unsigned char>(clipped[i]);
            const size_t length = c < 0x80 ? 1 : (c >> 5) == 0x6 ? 2 : (c >> 4) == 0xE ? 3 : (c >> 3) == 0x1E ? 4 : 0;
            if (length == 0 || i + length > clipped.size()) { valid = false; break; }
            for (size_t k = 1; k < length; ++k) if ((static_cast<unsigned char>(clipped[i + k]) & 0xC0) != 0x80) valid = false;
            i += length;
        }
        check(valid, "valid UTF-8 after clipping");
    });

    const std::string i18n_fact =
        "card: i18n\npenalty: 10\ninclude: views/**\n"
        "catalog: web | en.json | json\ncatalog: web | es.json | json\n"
        "catalog: api | en.yml | yaml\ncatalog: api | es.yml | yaml\n"
        "placeholder: web | \\{([a-z]+)\\}\nplaceholder: api | %\\{([a-z]+)\\}\n"
        "uses: web | views/** | \\bt\\(\\s*'([a-z.]+)'\nreport_unused: web\n"
        "pattern: untranslated_text | 1 |  | el\\(\\s*'[a-z0-9]+'\\s*,\\s*\\{[^{}]*\\}\\s*,\\s*'[A-Za-z]\n";
    test("i18n: complete catalogs, used keys, and no literal UI text score 100", [&] {
        const auto result = run("i18n", i18n_fact, {
            file("en.json", {"{", "  \"save\": \"Save {name}\",", "  \"title\": \"Title\"", "}"}),
            file("es.json", {"{", "  \"save\": \"Guardar {name}\",", "  \"title\": \"Título\"", "}"}),
            file("en.yml", {"en:", "  errors:", "    missing: \"Missing %{thing}\"", "  title: Title"}),
            file("es.yml", {"es:", "  errors:", "    missing: \"Falta %{thing}\"", "  title: Título"}),
            file("views/a.js", {"el('h2', {}, t('title'));", "el('button', { type: 'button' }, t('save', { name }));"})});
        check_equal(result.findings.size(), size_t(0), "no findings");
        check_equal(result.metrics.at("keys:api"), 2.0, "nested YAML keys flattened");
        check_equal(result.score, 100.0, "full score");
    });

    test("i18n: missing and empty translations, parameter drift, unknown and unused keys, literal text", [&] {
        const auto result = run("i18n", i18n_fact, {
            file("en.json", {"{", "  \"save\": \"Save {name}\",", "  \"title\": \"Title\",", "  \"old\": \"Old\"", "}"}),
            file("es.json", {"{", "  \"save\": \"Guardar {nombre}\",", "  \"old\": \" \"", "}"}),
            file("en.yml", {"en:", "  title: Title"}), file("es.yml", {"es:", "  title: Título"}),
            file("views/a.js", {"el('h2', {}, 'Settings');", "el('p', {}, t('title'));", "el('p', {}, t('save'));", "el('p', {}, t('nope'));"})});
        std::multiset<std::string> labels;
        for (const auto& f : result.findings) labels.insert(f.label);
        check_equal(labels.count("missing_translation"), size_t(1), "title missing in es");
        check_equal(labels.count("parameter_mismatch"), size_t(1), "{name} vs {nombre}");
        check_equal(labels.count("empty_translation"), size_t(1), "blank es text");
        check_equal(labels.count("unknown_key"), size_t(1), "t('nope')");
        check_equal(labels.count("unused_key"), size_t(1), "old is never used");
        check_equal(labels.count("untranslated_text"), size_t(1), "literal 'Settings'");
    });

    if (argc > 1) real_fact_tests(argv[1]);

    std::cout << passes << " checks passed, " << failures << " failed\n";
    return failures == 0 ? 0 : 1;
}
