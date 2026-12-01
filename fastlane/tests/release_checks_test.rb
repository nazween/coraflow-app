# frozen_string_literal: true

# Unit tests for the pure rules in fastlane/lib/release_checks.rb. Plain Ruby and minitest, no gems needed:
#   ruby fastlane/tests/release_checks_test.rb
require "minitest/autorun"
require_relative "../lib/release_checks"

class ReleaseChecksTest < Minitest::Test
  R = CoraFlowRelease

  GOOD_INFO = {
    "CFBundleIdentifier" => "com.coracoraportal.staff",
    "CFBundleShortVersionString" => "3.0.0",
    "CFBundleVersion" => "212"
  }.freeze

  GOOD_ENTITLEMENTS = {
    "aps-environment" => "production",
    "com.apple.developer.associated-domains" => [
      "webcredentials:portal.coracoraresorts.com",
      "applinks:portal.coracoraresorts.com"
    ],
    "get-task-allow" => false
  }.freeze

  def problems(info: GOOD_INFO, entitlements: GOOD_ENTITLEMENTS, build: 212)
    R.ipa_problems(info: info, entitlements: entitlements, build_number: build)
  end

  # --- build number guard

  def test_build_number_accepts_200_and_above
    assert_equal 200, R.parse_build_number("200")
    assert_equal 212, R.parse_build_number(" 212 ")
    assert_equal 5000, R.parse_build_number("5000")
  end

  def test_build_number_refuses_values_below_200
    error = assert_raises(R::Error) { R.parse_build_number("199") }
    assert_match(/below 200/, error.message)
    assert_raises(R::Error) { R.parse_build_number("147") }
    assert_raises(R::Error) { R.parse_build_number("1") }
  end

  def test_build_number_refuses_missing_and_malformed_values
    ["", "   ", nil, "abc", "2.0", "-300", "0", "0200", "200a", "1e3"].each do |raw|
      assert_raises(R::Error, "expected #{raw.inspect} to be refused") { R.parse_build_number(raw) }
    end
  end

  def test_build_number_error_names_the_variable
    error = assert_raises(R::Error) { R.parse_build_number(nil) }
    assert_includes error.message, "IOS_BUILD_NUMBER"
  end

  def test_version_code_needs_at_least_4
    assert_equal 4, R.parse_version_code("4")
    assert_equal 9, R.parse_version_code("9")
    assert_raises(R::Error) { R.parse_version_code("3") }
    assert_raises(R::Error) { R.parse_version_code(nil) }
  end

  # --- API key

  def test_api_key_with_escaped_line_breaks_gets_real_ones
    raw = '-----BEGIN PRIVATE KEY-----\nAAAA\nBBBB\n-----END PRIVATE KEY-----'
    key = R.normalize_api_key(raw)
    assert_equal "-----BEGIN PRIVATE KEY-----\nAAAA\nBBBB\n-----END PRIVATE KEY-----\n", key
  end

  def test_api_key_error_never_contains_the_value
    secret = "not-a-key-0123456789"
    error = assert_raises(R::Error) { R.normalize_api_key(secret) }
    refute_includes error.message, secret
    assert_raises(R::Error) { R.normalize_api_key("") }
    assert_raises(R::Error) { R.normalize_api_key(nil) }
  end

  # --- certificate limit

  def test_certificate_limit_messages_are_recognised
    [
      "Could not create a new certificate as you reached the maximum number of certificates for this account.",
      "Could not create another Distribution certificate, reached the maximum number of available Distribution certificates.",
      "You already have a current Distribution certificate or a pending certificate request."
    ].each { |message| assert R.certificate_limit_message?(message), message }
  end

  def test_other_errors_are_not_mistaken_for_the_limit
    ["Too many requests, backing off 4 seconds", "Authentication credentials are missing", "getaddrinfo failed", ""].each do |message|
      refute R.certificate_limit_message?(message), message
    end
  end

  # --- pod install fallback

  def test_source_fallback_counts_as_failure_by_default
    log = "[Prebuilt] No prebuilt artifacts found, reverting to building from source.\nPod installation complete!"
    assert R.source_fallback_is_failure?(log)
  end

  def test_source_fallback_is_fine_when_asked_for
    log = "No prebuilt artifacts found, reverting to building from source."
    refute R.source_fallback_is_failure?(log, podfile_properties: { "ios.buildReactNativeFromSource" => "true" })
    refute R.source_fallback_is_failure?(log, allow: true)
  end

  def test_clean_pod_log_is_not_a_failure
    refute R.source_fallback_is_failure?("Pod installation complete! There are 90 dependencies.")
  end

  # --- frameworks

  def test_linked_frameworks_are_read_from_otool_output
    output = <<~OTOOL
      /path/CoraFlow:
        /usr/lib/libSystem.B.dylib (compatibility version 1.0.0)
        @rpath/hermesvm.framework/hermesvm (compatibility version 1.0.0)
        @rpath/React.framework/React (compatibility version 1.0.0)
        @rpath/hermesvm.framework/hermesvm (compatibility version 1.0.0)
        @rpath/libswift_Concurrency.dylib (compatibility version 1.0.0)
    OTOOL
    assert_equal ["React.framework", "hermesvm.framework"], R.linked_frameworks(output)
  end

  def test_missing_frameworks_are_the_linked_ones_that_are_not_embedded
    assert_equal ["React.framework"], R.missing_frameworks(["React.framework", "hermesvm.framework"], ["hermesvm.framework"])
    assert_empty R.missing_frameworks(["hermesvm.framework"], ["hermesvm.framework", "Other.framework"])
  end

  # --- the finished IPA

  def test_a_correct_ipa_has_no_problems
    assert_empty problems
  end

  def test_wrong_bundle_id_is_reported
    list = problems(info: GOOD_INFO.merge("CFBundleIdentifier" => "com.example.other"))
    assert_equal 1, list.length
    assert_match(/Bundle id/, list.first)
  end

  def test_marketing_version_must_be_3_x
    assert_empty problems(info: GOOD_INFO.merge("CFBundleShortVersionString" => "3.4.1"))
    ["2.0", "2.0.0", "3", "30.0.0", "", nil].each do |version|
      refute_empty problems(info: GOOD_INFO.merge("CFBundleShortVersionString" => version)), version.inspect
    end
  end

  def test_build_number_in_the_ipa_must_match
    list = problems(info: GOOD_INFO.merge("CFBundleVersion" => "147"))
    assert_equal 1, list.length
    assert_match(/Build number/, list.first)
  end

  def test_push_environment_must_be_production
    list = problems(entitlements: GOOD_ENTITLEMENTS.merge("aps-environment" => "development"))
    assert_equal 1, list.length
    assert_match(/aps-environment/, list.first)
    refute_empty problems(entitlements: GOOD_ENTITLEMENTS.reject { |key, _| key == "aps-environment" })
  end

  def test_both_associated_domains_are_required
    one = GOOD_ENTITLEMENTS.merge("com.apple.developer.associated-domains" => ["applinks:portal.coracoraresorts.com"])
    list = problems(entitlements: one)
    assert_equal 1, list.length
    assert_match(/webcredentials/, list.first)
    none = GOOD_ENTITLEMENTS.reject { |key, _| key == "com.apple.developer.associated-domains" }
    assert_equal 2, problems(entitlements: none).length
  end

  def test_a_development_signature_is_refused
    refute_empty problems(entitlements: GOOD_ENTITLEMENTS.merge("get-task-allow" => true))
  end

  def test_an_unsigned_app_is_refused
    refute_empty problems(entitlements: {})
  end

  def test_several_problems_are_all_listed
    list = problems(
      info: GOOD_INFO.merge("CFBundleIdentifier" => "x", "CFBundleVersion" => "1"),
      entitlements: GOOD_ENTITLEMENTS.merge("aps-environment" => "development")
    )
    assert_equal 3, list.length
  end
end
