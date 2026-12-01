# frozen_string_literal: true

# Runs the lanes in ../Fastfile against a small stand-in for fastlane, so the order of the steps, the settings handed
# to each action and the safety rules can be checked on any machine (no Mac, no Apple account, no network):
#   ruby fastlane/tests/fastfile_test.rb
#
# The stand-in records every action a lane calls. Commands that need macOS (expo, pod, unzip, codesign...) are replaced
# by recorders. This does not replace one real run on a Mac, which is the job of task F-CI-02.
require "minitest/autorun"
require "fileutils"
require "json"
require "tmpdir"
require_relative "../lib/release_checks"

FASTLANE_FOLDER = File.expand_path("..", __dir__)
FASTFILE_PATH = File.join(FASTLANE_FOLDER, "Fastfile")
APPFILE_PATH = File.join(FASTLANE_FOLDER, "Appfile")

class FakeFastlaneError < StandardError; end

module FakeUI
  def self.user_error!(message)
    raise FakeFastlaneError, message
  end

  %i[message important success command error].each do |name|
    define_singleton_method(name) { |*_args| nil }
  end
end

# What `self` is while fastlane runs a Fastfile: the DSL (platform, desc, lane) plus "any other method is an action".
class FakeFastfile
  attr_reader :lanes, :calls

  def initialize
    @lanes = {}
    @calls = []
    @lane_context = {}
    @platform = nil
    @description = nil
    @action_results = {}
  end

  def default_platform(_name); end

  def platform(name)
    @platform = name
    yield
    @platform = nil
  end

  def desc(text)
    @description = text
  end

  def lane(name, &block)
    @lanes[[@platform, name]] = { block: block, description: @description }
    @description = nil
  end

  def results(hash)
    @action_results.merge!(hash)
  end

  def action_names
    @calls.map(&:first)
  end

  def calls_to(name)
    @calls.select { |call| call.first == name }.map(&:last)
  end

  def run(platform, name)
    @lanes.fetch([platform, name])[:block].call({})
  end

  attr_reader :lane_context

  # fastlane lets Fastfiles load gems; here only "spaceship" needs to be ignored (the test supplies a fake one).
  def require(name)
    name == "spaceship" ? true : super
  end

  def method_missing(name, *args, &_block)
    @calls << [name, args.first]
    result = @action_results[name]
    result.respond_to?(:call) ? result.call(*args) : result
  end
end

# Stand-in for Spaceship::ConnectAPI::App / BetaGroup, used by the distribute_internal lane.
module Spaceship
  module ConnectAPI
    Group = Struct.new(:name, :is_internal_group, :has_access_to_all_builds)

    class App
      class << self
        attr_accessor :groups, :found

        def find(_bundle_id)
          found == false ? nil : new
        end
      end

      def get_beta_groups
        self.class.groups
      end
    end
  end
end

class FastfileTest < Minitest::Test
  ENV_KEYS = %w[
    CI MATCH_READONLY IOS_BUILD_NUMBER APPLE_TEAM_ID GOOGLE_SERVICES_PLIST GOOGLE_SERVICES_JSON EXPO_PUBLIC_HANDOFF_PROBE
    APP_STORE_CONNECT_KEY_ID APP_STORE_CONNECT_ISSUER_ID APP_STORE_CONNECT_KEY_P8 ANDROID_RELEASE_ENABLED
    ANDROID_VERSION_CODE ANDROID_KEYSTORE_PATH ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD
    PLAY_SERVICE_ACCOUNT_JSON MATCH_PASSWORD ALLOW_RN_SOURCE_BUILD
    ORG_GRADLE_PROJECT_android.injected.signing.store.file ORG_GRADLE_PROJECT_android.injected.signing.store.password
    ORG_GRADLE_PROJECT_android.injected.signing.key.alias ORG_GRADLE_PROJECT_android.injected.signing.key.password
    sigh_com.coracoraportal.staff_appstore_profile-name
  ].freeze

  PROFILE_VAR = "sigh_com.coracoraportal.staff_appstore_profile-name"
  FAKE_KEY = "-----BEGIN PRIVATE KEY-----\nTESTKEYTESTKEY\n-----END PRIVATE KEY-----"

  def setup
    @saved_env = ENV_KEYS.to_h { |key| [key, ENV[key]] }
    ENV_KEYS.each { |key| ENV.delete(key) }
    @tmp = Dir.mktmpdir("fastfile-test")
    Spaceship::ConnectAPI::App.groups = [Spaceship::ConnectAPI::Group.new("Staffs", true, false)]
    Spaceship::ConnectAPI::App.found = true
  end

  def teardown
    @saved_env.each { |key, value| value.nil? ? ENV.delete(key) : ENV[key] = value }
    FileUtils.remove_entry(@tmp) if @tmp && File.directory?(@tmp)
  end

  # Loads the real Fastfile into a fresh stand-in. Shell and macOS steps are recorders unless a test keeps the real one.
  def load_fastfile(keep: [])
    fast = FakeFastfile.new
    fast.singleton_class.const_set(:UI, FakeUI)
    fast.results(app_store_connect_api_key: { key_id: "TESTKEY" })
    Dir.chdir(FASTLANE_FOLDER) { fast.instance_eval(File.read(FASTFILE_PATH), FASTFILE_PATH) }

    unless keep.include?(:verify_ipa!)
      fast.define_singleton_method(:verify_ipa!) { |ipa, build| @calls << [:verify_ipa!, [ipa, build]] }
    end
    fast.define_singleton_method(:run_command!) { |*command, **_options| @calls << [:run_command!, command] }
    fast.define_singleton_method(:pod_install!) { @calls << [:pod_install!, nil] } unless keep.include?(:pod_install!)
    unless keep.include?(:internal_group!)
      fast.define_singleton_method(:internal_group!) do |name|
        @calls << [:internal_group!, name]
        Spaceship::ConnectAPI::Group.new(name, true, Spaceship::ConnectAPI::App.groups.first&.has_access_to_all_builds)
      end
    end
    fast
  end

  def good_ios_env(extra = {})
    plist = File.join(@tmp, "GoogleService-Info.plist")
    File.write(plist, "<plist/>")
    {
      "APP_STORE_CONNECT_KEY_ID" => "TESTKEY123",
      "APP_STORE_CONNECT_ISSUER_ID" => "00000000-0000-0000-0000-000000000000",
      "APP_STORE_CONNECT_KEY_P8" => FAKE_KEY,
      "IOS_BUILD_NUMBER" => "212",
      "GOOGLE_SERVICES_PLIST" => plist,
      PROFILE_VAR => "match AppStore com.coracoraportal.staff"
    }.merge(extra).each { |key, value| ENV[key] = value }
  end

  def error_from
    yield
    flunk "expected the lane to stop with an error"
  rescue FakeFastlaneError => e
    e.message
  end

  def fastfile_code_lines
    File.readlines(FASTFILE_PATH).reject { |line| line.strip.start_with?("#") }
  end

  # --- structure

  def test_the_expected_lanes_exist_with_descriptions
    fast = load_fastfile
    [%i[ios certs], %i[ios beta], %i[ios distribute_internal], %i[android beta]].each do |key|
      assert fast.lanes.key?(key), "missing lane #{key.inspect}"
      refute_empty fast.lanes[key][:description].to_s, "lane #{key.inspect} has no description"
    end
  end

  def test_appfile_names_the_app_and_team_and_no_account
    text = File.read(APPFILE_PATH)
    assert_match(/app_identifier\("com\.coracoraportal\.staff"\)/, text)
    assert_match(/team_id\("AF3NXJY5P3"\)/, text)
    code = text.lines.reject { |line| line.strip.start_with?("#") }.join
    refute_match(/apple_id|@|password|\.p8|key/i, code)
  end

  def test_fastfile_constants_match_the_appfile
    load_fastfile
    appfile = File.read(APPFILE_PATH)
    assert_includes appfile, "\"#{CoraFlowRelease::APP_IDENTIFIER}\""
    assert_includes appfile, "\"#{CoraFlowRelease::TEAM_ID}\""
  end

  def test_the_header_explains_what_the_lanes_never_do
    header = File.read(FASTFILE_PATH).lines.first(30).join
    assert_match(/NEVER DO/i, header)
    %w[nuke revok register_devices deliver upload_to_app_store].each { |word| assert_includes header, word }
  end

  def test_no_code_line_calls_a_forbidden_action
    forbidden = /\b(match_nuke|nuke|revoke|revoke_certificate|register_device|register_devices|deliver|upload_to_app_store|
                 get_certificates|get_provisioning_profile|cert|sigh|produce|clean_up_certificates|delete_certificate)\b/x
    fastfile_code_lines.each do |line|
      code = line.gsub(/"[^"]*"/, '""').sub(/\s#.*\z/, "")
      refute_match(forbidden, code, "forbidden action in: #{line.strip}")
    end
  end

  def test_the_workspace_and_scheme_come_from_one_name
    fast = load_fastfile
    assert_equal "CoraFlow", fast.singleton_class.const_get(:APP_NAME)
    assert_equal "CoraFlow", fast.singleton_class.const_get(:IOS_SCHEME)
    assert fast.singleton_class.const_get(:IOS_WORKSPACE).end_with?("ios/CoraFlow.xcworkspace")
    assert fast.singleton_class.const_get(:IOS_PROJECT).end_with?("ios/CoraFlow.xcodeproj")
  end

  # --- ios certs

  def test_certs_creates_through_match_in_git_storage_with_the_api_key
    good_ios_env
    fast = load_fastfile
    fast.run(:ios, :certs)

    assert_equal %i[setup_ci app_store_connect_api_key match], fast.action_names
    key_call = fast.calls_to(:app_store_connect_api_key).first
    assert_equal "TESTKEY123", key_call[:key_id]
    assert_equal "00000000-0000-0000-0000-000000000000", key_call[:issuer_id]
    assert_includes key_call[:key_content], "BEGIN PRIVATE KEY"

    match_call = fast.calls_to(:match).first
    assert_equal "appstore", match_call[:type]
    assert_equal "git", match_call[:storage_mode]
    assert_equal "git@github.com:itcora-cell/coraflow-certs.git", match_call[:git_url]
    assert_equal "com.coracoraportal.staff", match_call[:app_identifier]
    assert_equal "AF3NXJY5P3", match_call[:team_id]
    assert_equal false, match_call[:readonly]
    assert_equal "false", ENV["MATCH_READONLY"]
    assert_equal({ key_id: "TESTKEY" }, match_call[:api_key])
  end

  def test_certs_stops_with_a_clear_message_when_apple_has_no_room_for_a_certificate
    good_ios_env
    fast = load_fastfile
    fast.results(match: lambda { |*|
      raise FakeFastlaneError, "Could not create a new certificate as you reached the maximum number of certificates for this account."
    })
    message = error_from { fast.run(:ios, :certs) }
    assert_match(/limit/, message)
    assert_match(/revoked nothing/, message)
    assert_match(/Apple said: Could not create a new certificate as you reached the maximum number/, message)
    assert_equal %i[setup_ci app_store_connect_api_key match], fast.action_names
  end

  def test_certs_passes_other_errors_through_unchanged
    good_ios_env
    fast = load_fastfile
    fast.results(match: ->(*) { raise FakeFastlaneError, "Authentication credentials are missing" })
    assert_equal "Authentication credentials are missing", error_from { fast.run(:ios, :certs) }
  end

  def test_certs_needs_the_api_key_secrets
    good_ios_env
    ENV.delete("APP_STORE_CONNECT_KEY_P8")
    assert_match(/APP_STORE_CONNECT_KEY_P8/, error_from { load_fastfile.run(:ios, :certs) })
    good_ios_env
    ENV.delete("APP_STORE_CONNECT_KEY_ID")
    assert_match(/APP_STORE_CONNECT_KEY_ID/, error_from { load_fastfile.run(:ios, :certs) })
  end

  def test_a_wrong_team_id_in_the_environment_is_refused
    good_ios_env("APPLE_TEAM_ID" => "ZZZZZZZZZZ")
    assert_match(/different team/, error_from { load_fastfile.run(:ios, :certs) })
    good_ios_env("APPLE_TEAM_ID" => "AF3NXJY5P3")
    load_fastfile.run(:ios, :certs)
  end

  # --- ios beta

  def test_beta_runs_the_steps_in_order_with_the_right_settings
    good_ios_env
    fast = load_fastfile
    fast.results(build_app: lambda { |*|
      fast.lane_context[:IPA_OUTPUT_PATH] = "/tmp/CoraFlow.ipa"
      nil
    })
    fast.run(:ios, :beta)

    assert_equal(
      %i[setup_ci app_store_connect_api_key run_command! pod_install! match update_code_signing_settings build_app verify_ipa! upload_to_testflight],
      fast.action_names
    )
    assert_equal "212", ENV["IOS_BUILD_NUMBER"]
    assert_equal [%w[npx expo prebuild --platform ios --clean --no-install]], fast.calls_to(:run_command!)

    match_call = fast.calls_to(:match).first
    assert_equal true, match_call[:readonly]
    assert_equal "appstore", match_call[:type]
    assert_equal "git@github.com:itcora-cell/coraflow-certs.git", match_call[:git_url]

    signing = fast.calls_to(:update_code_signing_settings).first
    assert_equal false, signing[:use_automatic_signing]
    assert_equal "AF3NXJY5P3", signing[:team_id]
    assert_equal "Apple Distribution", signing[:code_sign_identity]
    assert_equal "match AppStore com.coracoraportal.staff", signing[:profile_name]
    assert_equal "com.coracoraportal.staff", signing[:bundle_identifier]
    assert signing[:path].end_with?("ios/CoraFlow.xcodeproj")

    build = fast.calls_to(:build_app).first
    assert build[:workspace].end_with?("ios/CoraFlow.xcworkspace")
    assert_equal "CoraFlow", build[:scheme]
    assert_equal "app-store", build[:export_method]
    assert_equal "manual", build[:export_options][:signingStyle]
    assert_equal({ "com.coracoraportal.staff" => "match AppStore com.coracoraportal.staff" }, build[:export_options][:provisioningProfiles])

    assert_equal [["/tmp/CoraFlow.ipa", 212]], fast.calls_to(:verify_ipa!)

    upload = fast.calls_to(:upload_to_testflight).first
    assert_equal "/tmp/CoraFlow.ipa", upload[:ipa]
    assert_equal true, upload[:skip_waiting_for_build_processing]
    assert_equal true, upload[:skip_submission]
    assert_equal false, upload[:distribute_external]
    assert_equal false, upload[:notify_external_testers]
    assert_equal false, upload[:submit_beta_review]
    refute upload.key?(:groups), "the beta lane must not name any group"
  end

  def test_secrets_are_taken_out_of_the_environment_before_the_build_programs_start
    good_ios_env("MATCH_PASSWORD" => "test-only-password")
    fast = load_fastfile
    seen = {}
    fast.define_singleton_method(:run_command!) { |*_command, **_options| seen[:key_before_prebuild] = ENV["APP_STORE_CONNECT_KEY_P8"] }
    fast.define_singleton_method(:pod_install!) { seen[:match_password_before_match] = ENV["MATCH_PASSWORD"] }
    fast.results(build_app: lambda { |*|
      seen[:match_password_at_build] = ENV["MATCH_PASSWORD"]
      seen[:key_at_build] = ENV["APP_STORE_CONNECT_KEY_P8"]
      fast.lane_context[:IPA_OUTPUT_PATH] = "/tmp/CoraFlow.ipa"
    })
    fast.run(:ios, :beta)

    assert_nil seen[:key_before_prebuild], "the API key text must not reach expo prebuild"
    assert_equal "test-only-password", seen[:match_password_before_match], "match still needs the password"
    assert_nil seen[:match_password_at_build], "the match password must not reach xcodebuild"
    assert_nil seen[:key_at_build]
  end

  def test_beta_refuses_a_build_number_below_200_before_doing_any_work
    good_ios_env("IOS_BUILD_NUMBER" => "199")
    fast = load_fastfile
    assert_match(/below 200/, error_from { fast.run(:ios, :beta) })
    assert_equal %i[setup_ci app_store_connect_api_key], fast.action_names
  end

  def test_beta_refuses_a_missing_build_number
    good_ios_env
    ENV.delete("IOS_BUILD_NUMBER")
    assert_match(/IOS_BUILD_NUMBER is not set/, error_from { load_fastfile.run(:ios, :beta) })
  end

  def test_beta_stops_without_the_firebase_file
    good_ios_env("GOOGLE_SERVICES_PLIST" => File.join(@tmp, "missing.plist"))
    fast = load_fastfile
    assert_match(/Firebase iOS file was not found/, error_from { fast.run(:ios, :beta) })
    refute_includes fast.action_names, :run_command!
  end

  def test_beta_asks_for_the_certs_lane_when_match_has_no_profile
    good_ios_env
    ENV.delete(PROFILE_VAR)
    fast = load_fastfile
    assert_match(/ios certs/, error_from { fast.run(:ios, :beta) })
    refute_includes fast.action_names, :build_app
  end

  def test_beta_takes_the_profile_name_from_the_match_mapping_when_the_variable_is_absent
    good_ios_env
    ENV.delete(PROFILE_VAR)
    fast = load_fastfile
    fast.lane_context[:MATCH_PROVISIONING_PROFILE_MAPPING] = { "com.coracoraportal.staff" => "mapped profile" }
    fast.results(build_app: ->(*) { fast.lane_context[:IPA_OUTPUT_PATH] = "/tmp/CoraFlow.ipa" })
    fast.run(:ios, :beta)
    assert_equal "mapped profile", fast.calls_to(:update_code_signing_settings).first[:profile_name]
  end

  def test_beta_never_calls_a_forbidden_action
    good_ios_env
    fast = load_fastfile
    fast.results(build_app: ->(*) { fast.lane_context[:IPA_OUTPUT_PATH] = "/tmp/CoraFlow.ipa" })
    fast.run(:ios, :beta)
    good_ios_env # the lanes take the secrets out of the environment, so put them back for the next lane
    fast.run(:ios, :certs)
    good_ios_env
    fast.run(:ios, :distribute_internal)
    forbidden = %i[match_nuke nuke revoke register_devices deliver upload_to_app_store cert sigh produce]
    assert_empty fast.action_names & forbidden
    refute_empty fast.action_names, "the lanes recorded no actions"
  end

  # --- pod install with retries (real code, with the pod runs replaced by canned results)

  FELL_BACK_LOG = "[Prebuilt] No prebuilt artifacts found, reverting to building from source.
Pod installation complete!"

  # results: one [succeeded, log] pair per attempt. Returns what happened.
  def run_pod_install(results, properties: {})
    fast = load_fastfile(keep: [:pod_install!])
    queue = results.dup
    seen = { attempts: 0, waits: [], cleared: 0 }
    fast.define_singleton_method(:pod_install_once) do
      seen[:attempts] += 1
      queue.shift
    end
    fast.define_singleton_method(:podfile_properties) { properties }
    fast.define_singleton_method(:clear_pod_caches!) { seen[:cleared] += 1 }
    fast.define_singleton_method(:sleep) { |seconds| seen[:waits] << seconds }
    error = nil
    begin
      fast.pod_install!
    rescue FakeFastlaneError => e
      error = e.message
    end
    seen.merge(error: error)
  end

  def test_pod_install_runs_once_when_it_works
    seen = run_pod_install([[true, "Pod installation complete!"]])
    assert_equal 1, seen[:attempts]
    assert_empty seen[:waits]
    assert_nil seen[:error]
  end

  def test_pod_install_retries_after_a_failure_and_waits_between_attempts
    seen = run_pod_install([[false, "network error"], [true, "Pod installation complete!"]])
    assert_equal 2, seen[:attempts]
    assert_equal [30], seen[:waits]
    assert_equal 1, seen[:cleared]
    assert_nil seen[:error]
  end

  def test_pod_install_treats_a_silent_source_fallback_as_a_failure
    seen = run_pod_install([[true, FELL_BACK_LOG], [true, "Pod installation complete!"]])
    assert_equal 2, seen[:attempts]
    assert_nil seen[:error]
  end

  def test_pod_install_gives_up_after_three_attempts_with_a_clear_message
    seen = run_pod_install([[false, "x"], [true, FELL_BACK_LOG], [false, "y"]])
    assert_equal 3, seen[:attempts]
    assert_equal [30, 30], seen[:waits]
    assert_match(/3 attempts/, seen[:error])
    assert_match(/ALLOW_RN_SOURCE_BUILD/, seen[:error])
  end

  def test_a_source_build_is_fine_when_the_project_asks_for_it
    seen = run_pod_install([[true, FELL_BACK_LOG]], properties: { "ios.buildReactNativeFromSource" => "true" })
    assert_equal 1, seen[:attempts]
    assert_nil seen[:error]
  end

  def test_a_source_build_is_fine_when_the_person_running_the_lane_allows_it
    ENV["ALLOW_RN_SOURCE_BUILD"] = "1"
    seen = run_pod_install([[true, FELL_BACK_LOG]])
    assert_equal 1, seen[:attempts]
    assert_nil seen[:error]
  end

  # --- the IPA check (real code, with the macOS tools replaced by canned answers)

  def with_fake_ipa(info:, entitlements:, otool: "", frameworks: [])
    fast = load_fastfile(keep: [:verify_ipa!])
    ipa = File.join(@tmp, "CoraFlow.ipa")
    File.write(ipa, "zip")
    fast.define_singleton_method(:capture_command) do |*command, stdin: nil|
      case command.first
      when "unzip"
        app = File.join(command.last, "Payload", "CoraFlow.app")
        FileUtils.mkdir_p(app)
        File.write(File.join(app, "CoraFlow"), "binary")
        frameworks.each do |name|
          FileUtils.mkdir_p(File.join(app, "Frameworks", name))
          File.write(File.join(app, "Frameworks", name, name.sub(".framework", "")), "binary")
        end
        ["", "", true]
      when "plutil" then [(stdin ? entitlements : info).to_json, "", true]
      when "codesign" then ["<?xml version=\"1.0\"?><plist/>", "", true]
      when "otool" then [otool, "", true]
      else ["", "unexpected command", false]
      end
    end
    yield fast, ipa
  end

  GOOD_INFO = {
    "CFBundleIdentifier" => "com.coracoraportal.staff", "CFBundleShortVersionString" => "3.0.0",
    "CFBundleVersion" => "212", "CFBundleExecutable" => "CoraFlow"
  }.freeze
  GOOD_ENTITLEMENTS = {
    "aps-environment" => "production",
    "com.apple.developer.associated-domains" => %w[webcredentials:portal.coracoraresorts.com applinks:portal.coracoraresorts.com]
  }.freeze

  def test_verify_ipa_passes_a_correct_ipa
    otool = "x:\n  @rpath/hermesvm.framework/hermesvm (compatibility version 1.0.0)\n"
    with_fake_ipa(info: GOOD_INFO, entitlements: GOOD_ENTITLEMENTS, otool: otool, frameworks: ["hermesvm.framework"]) do |fast, ipa|
      fast.verify_ipa!(ipa, 212)
    end
  end

  def test_verify_ipa_refuses_development_push_and_wrong_build_number
    entitlements = GOOD_ENTITLEMENTS.merge("aps-environment" => "development")
    with_fake_ipa(info: GOOD_INFO.merge("CFBundleVersion" => "100"), entitlements: entitlements) do |fast, ipa|
      message = error_from { fast.verify_ipa!(ipa, 212) }
      assert_match(/aps-environment/, message)
      assert_match(/Build number/, message)
    end
  end

  def test_verify_ipa_refuses_a_framework_that_is_linked_but_not_embedded
    otool = "x:\n  @rpath/React.framework/React (compatibility version 1.0.0)\n"
    with_fake_ipa(info: GOOD_INFO, entitlements: GOOD_ENTITLEMENTS, otool: otool) do |fast, ipa|
      assert_match(/React\.framework.*not embedded/, error_from { fast.verify_ipa!(ipa, 212) })
    end
  end

  def test_verify_ipa_refuses_a_missing_file
    with_fake_ipa(info: GOOD_INFO, entitlements: GOOD_ENTITLEMENTS) do |fast, _ipa|
      assert_match(/did not return an IPA/, error_from { fast.verify_ipa!(File.join(@tmp, "nothing.ipa"), 212) })
    end
  end

  # --- ios distribute_internal

  def test_distribute_internal_adds_the_build_to_the_internal_group_only
    good_ios_env
    fast = load_fastfile
    fast.run(:ios, :distribute_internal)

    assert_equal %i[app_store_connect_api_key internal_group! upload_to_testflight], fast.action_names
    upload = fast.calls_to(:upload_to_testflight).first
    assert_equal true, upload[:distribute_only]
    assert_equal "212", upload[:build_number]
    assert_equal ["Staffs"], upload[:groups]
    assert_equal false, upload[:distribute_external]
    assert_equal false, upload[:notify_external_testers]
    assert_equal false, upload[:submit_beta_review]
    refute upload.key?(:skip_submission), "skip_submission would make pilot return before adding the group"
    refute upload.key?(:ipa)
  end

  def test_distribute_internal_needs_a_build_number_of_200_or_more
    good_ios_env("IOS_BUILD_NUMBER" => "150")
    fast = load_fastfile
    assert_match(/below 200/, error_from { fast.run(:ios, :distribute_internal) })
    refute_includes fast.action_names, :upload_to_testflight
  end

  def test_distribute_internal_does_nothing_when_the_group_already_gets_every_build
    good_ios_env
    Spaceship::ConnectAPI::App.groups = [Spaceship::ConnectAPI::Group.new("Staffs", true, true)]
    fast = load_fastfile
    fast.run(:ios, :distribute_internal)
    refute_includes fast.action_names, :upload_to_testflight
  end

  def test_distribute_internal_refuses_a_group_that_is_not_internal
    good_ios_env
    Spaceship::ConnectAPI::App.groups = [Spaceship::ConnectAPI::Group.new("Staffs", false, false)]
    fast = load_fastfile(keep: [:internal_group!])
    assert_match(/not an internal group/, error_from { fast.run(:ios, :distribute_internal) })
    refute_includes fast.action_names, :upload_to_testflight
  end

  def test_distribute_internal_refuses_a_group_that_does_not_exist
    good_ios_env
    Spaceship::ConnectAPI::App.groups = [Spaceship::ConnectAPI::Group.new("Other", true, false)]
    fast = load_fastfile(keep: [:internal_group!])
    assert_match(/does not exist/, error_from { fast.run(:ios, :distribute_internal) })
    refute_includes fast.action_names, :upload_to_testflight
  end

  # --- android

  def good_android_env
    keystore = File.join(@tmp, "upload.keystore")
    File.write(keystore, "k")
    json = File.join(@tmp, "google-services.json")
    File.write(json, "{}")
    {
      "ANDROID_RELEASE_ENABLED" => "1", "ANDROID_VERSION_CODE" => "4", "ANDROID_KEYSTORE_PATH" => keystore,
      "ANDROID_KEYSTORE_PASSWORD" => "pw1", "ANDROID_KEY_ALIAS" => "upload", "ANDROID_KEY_PASSWORD" => "pw2",
      "PLAY_SERVICE_ACCOUNT_JSON" => "{}", "GOOGLE_SERVICES_JSON" => json
    }.each { |key, value| ENV[key] = value }
  end

  def test_android_beta_is_switched_off_by_default
    fast = load_fastfile
    assert_equal "Android release is not enabled yet", error_from { fast.run(:android, :beta) }
    assert_empty fast.action_names
  end

  def test_android_beta_is_switched_off_for_any_value_but_1
    good_android_env
    ENV["ANDROID_RELEASE_ENABLED"] = "true"
    assert_equal "Android release is not enabled yet", error_from { load_fastfile.run(:android, :beta) }
  end

  def test_android_beta_builds_a_bundle_and_uploads_to_the_internal_track_when_enabled
    good_android_env
    fast = load_fastfile
    fast.results(gradle: ->(*) { fast.lane_context[:GRADLE_AAB_OUTPUT_PATH] = "/tmp/app-release.aab" })
    fast.run(:android, :beta)

    assert_equal %i[run_command! gradle upload_to_play_store], fast.action_names
    gradle = fast.calls_to(:gradle).first
    assert_equal "bundleRelease", gradle[:task]
    refute gradle.key?(:properties), "signing passwords must not be passed as printed gradle properties"
    assert_equal false, gradle[:print_command]
    assert_equal "pw1", ENV["ORG_GRADLE_PROJECT_android.injected.signing.store.password"]
    assert_equal "upload", ENV["ORG_GRADLE_PROJECT_android.injected.signing.key.alias"]
    upload = fast.calls_to(:upload_to_play_store).first
    assert_equal "internal", upload[:track]
    assert_equal "/tmp/app-release.aab", upload[:aab]
    assert_equal "com.coracoramaldives.coraflow", upload[:package_name]
    assert_equal true, upload[:skip_upload_metadata]
    assert_equal true, upload[:skip_upload_images]
  end

  def test_android_beta_refuses_a_version_code_below_4
    good_android_env
    ENV["ANDROID_VERSION_CODE"] = "3"
    assert_match(/ANDROID_VERSION_CODE/, error_from { load_fastfile.run(:android, :beta) })
  end
end
