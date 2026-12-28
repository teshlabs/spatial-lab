cmake_minimum_required(VERSION 3.16)
project(spatial_engine CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()
add_compile_options(-Wall -Wextra -Werror)

add_library(engine STATIC engine.cpp)

enable_testing()
file(GLOB_RECURSE tests CONFIGURE_DEPENDS tests/test_*.cpp effects/*/test_*.cpp)
foreach(src ${tests})
  get_filename_component(name ${src} NAME_WE)
  add_executable(${name} ${src})
  target_link_libraries(${name} PRIVATE engine)
  target_include_directories(${name} PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
  target_compile_definitions(${name} PRIVATE
    FILTER_DIR="${CMAKE_CURRENT_SOURCE_DIR}/../third_party/obr"
    HEAD_DIR="${CMAKE_CURRENT_SOURCE_DIR}/../third_party/sadie")
  add_test(NAME ${name} COMMAND ${name})
  if(name STREQUAL test_allocentric)
    target_compile_definitions(${name} PRIVATE GOLDEN="${CMAKE_CURRENT_SOURCE_DIR}/tests/data/panner.txt")
  endif()
  if(name STREQUAL test_importer)
    target_compile_definitions(${name} PRIVATE SOUNDS="${CMAKE_CURRENT_SOURCE_DIR}/../app/e2e/sounds")
  endif()
endforeach()

# For tools/check_panner.py's dense comparison with ear.
add_executable(panner_tool tests/panner_tool.cpp)
target_include_directories(panner_tool PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})

find_package(Threads REQUIRED)
target_link_libraries(test_lanes PRIVATE Threads::Threads)
target_sources(test_host PRIVATE native/host.cpp)
target_link_libraries(test_host PRIVATE Threads::Threads)

# Measures cost; see bench/bench.cpp.
add_executable(bench bench/bench.cpp)
target_link_libraries(bench PRIVATE engine Threads::Threads)
target_include_directories(bench PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
target_compile_definitions(bench PRIVATE
  FILTER_DIR="${CMAKE_CURRENT_SOURCE_DIR}/../third_party/obr"
  HEAD_DIR="${CMAKE_CURRENT_SOURCE_DIR}/../third_party/sadie")

# The Android app's host, built and tried here too; see native/render_tool.cpp.
add_executable(render_native native/render_tool.cpp native/host.cpp)
target_link_libraries(render_native PRIVATE engine Threads::Threads)

# What each room measures, for tools/measure_rooms.sh.
add_executable(room_tool tests/room_tool.cpp)
target_link_libraries(room_tool PRIVATE engine)
target_include_directories(room_tool PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
target_compile_definitions(room_tool PRIVATE
  FILTER_DIR="${CMAKE_CURRENT_SOURCE_DIR}/../third_party/obr"
  HEAD_DIR="${CMAKE_CURRENT_SOURCE_DIR}/../third_party/sadie")
